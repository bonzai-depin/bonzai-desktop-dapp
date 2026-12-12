import { confirmedReceipt } from './transactionReceipt.js';
/**
 * BonzAI — Content NFT Minting Service
 *
 * Orchestrates ERC-721 minting on the configured BonzAI economy chain.
 * 4 stages: upload content → upload metadata → mint on-chain → update store.
 *
 * A 3D token carries three files, each under its content address and checksum:
 * the model as glTF, one page that plays in any browser, and the source. The
 * owner needs nothing from BonzAI to use them (see portableAsset.js).
 */

import { mintLicenseStatus, resolveMintMediaBytes, validateMintFormat } from './mintValidation.js';
import { ethers } from 'ethers';
import { uploadGLBArtifact } from '../components/gen3d/glbExport.js';
import { portableManifest, sha256Hex, webPlayPageUrl, webPlayUrl } from './portableAsset.js';
import { fetchPermanent } from './ipfsGateways.js';
import { storageService } from './storage.service.js';
import { getEip1193Provider, switchNetwork, getSigner } from './web3.service.js';
import { markAsMinted } from '../stores/inferenceStore.js';
import { mintStore } from '../stores/mintStore.js';
import { CONFIG, ECONOMY_NETWORK_KEY } from '../config/web3.config.js';
import { canMintContentType, checkAllLevels } from './level.service.js';
import {
  buildBonzaiUtilitySnapshot,
  buildContributionManifest,
} from './bonzaiUtility.service.js';
import { CONTENT_TYPE_MAP, COLLECTIBLES_CLONE_ABI } from '../constants/index.js';

import { renderNFTCover } from './nftArtwork.js';
import { buildAudioPlayer, buildVideoPlayer } from './nftMediaPlayer.js';

function hasNsfwSignal(value) {
  return /\b(nsfw|adult|explicit|porn|erotic|nude|nudity|sex|sexual|gore)\b/i.test(String(value || ''));
}

function inferContentSafety({ generation = {}, prompt = '', title = '', description = '' } = {}) {
  const tags = Array.isArray(generation.tags) ? generation.tags.join(' ') : generation.tags || '';
  const nsfw = generation.nsfw === true
    || generation.isNsfw === true
    || generation.contentLevel === 'adult'
    || generation.safety?.nsfw === true
    || hasNsfwSignal(tags)
    || hasNsfwSignal(prompt)
    || hasNsfwSignal(title)
    || hasNsfwSignal(description);
  return {
    nsfw,
    discoverabilityAllowed: !nsfw,
    reason: nsfw ? 'NSFW/adult generations are excluded from marketplace discoverability.' : '',
  };
}

function openseaAssetUrl(chainId, contractAddress, tokenId) {
  if (!contractAddress || tokenId === undefined || tokenId === null) return null;
  const chainSlug = { 1: 'ethereum', 42161: 'arbitrum', 8453: 'base' }[Number(chainId)];
  return chainSlug ? `https://opensea.io/assets/${chainSlug}/${contractAddress}/${tokenId}` : null;
}

function normalizeRoyaltyRoute(route) {
  if (!Array.isArray(route)) return [];
  return route
    .filter(item => item && typeof item === 'object')
    .map(item => ({
      wallet: item.wallet || item.address || null,
      role: item.role || 'data_owner',
      weight: Number(item.weight || 1),
      contributionId: item.contributionId || item.contribution_id || null,
      contributionHash: item.contributionHash || item.contribution_hash || null,
    }))
    .filter(item => /^0x[a-fA-F0-9]{40}$/.test(item.wallet || ''));
}

function buildTrainingMaterialPolicy({ requested, contributionManifest, creator }) {
  const route = normalizeRoyaltyRoute(contributionManifest.royaltyRoute || contributionManifest.royalty_route);
  const fallbackRoute = creator
    ? [{
      wallet: creator,
      role: 'creator_data_owner',
      weight: 1,
      contributionId: contributionManifest.id || contributionManifest.contributionId || null,
      contributionHash: contributionManifest.contentHash || null,
    }]
    : [];

  return {
    eligible: requested === true,
    trainingAllowed: requested === true,
    commercialAllowed: contributionManifest.permissions?.commercialAllowed === true,
    royaltyBearing: requested === true,
    sourceContributionId: contributionManifest.id || contributionManifest.contributionId || null,
    sourceContentHash: contributionManifest.contentHash || null,
    downstreamRevenue: {
      mode: 'proof-of-contribution',
      allocationBasis: 'fine-tune revenue routes to royalty-bearing data owners referenced by the training asset',
      dataOwners: route.length ? route : fallbackRoute,
    },
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// BASE ERC-721 ABI (BonzaiCollectibles clone)
// ═══════════════════════════════════════════════════════════════════════════

const BASE_CONTENT_ABI = COLLECTIBLES_CLONE_ABI;

// Factory ABI (BonzaiCollectiblesFactory)
const FACTORY_ABI = [
  'function getOrCreateCollection(string name) returns (address)',
  'function getCollection(address user) view returns (address)',
  'function collections(address user) view returns (address)',
];

// Content type mapping imported from constants/index.js (CONTENT_TYPE_MAP)

// Cache the user's collection address to avoid redundant on-chain lookups
let _cachedCollectionAddress = null;
let _cachedCollectionOwner = null;

// ═══════════════════════════════════════════════════════════════════════════
// MAIN MINT FLOW
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Mint AI-generated content as an NFT on the selected network.
 *
 * @param {Object} params
 * @param {string|Buffer|Uint8Array} params.content - Content data (base64 string, buffer, or text)
 * @param {string} params.contentType - MIME type (e.g. 'image/webp', 'audio/wav')
 * @param {string} params.prompt - Original generation prompt
 * @param {Object} params.generation - Generation metadata { type, model, modelVersion, timestamp, parameters }
 * @param {string} params.title - NFT title
 * @param {string} params.description - NFT description
 * @param {string} params.inferenceType - Store type key ('image', 'audio', 'video', 'text', 'object')
 * @param {string} params.inferenceId - Inference record ID in store
 * @param {function} params.onProgress - Progress callback (stage, message, percent)
 * @returns {Object} { success, tokenId, transactionHash, explorerUrl, contentUrl, network }
 */
export async function mintContent({
  content,
  contentType,
  prompt,
  generation = {},
  title,
  description,
  inferenceType,
  inferenceId,
  customThumbnail,
  marketplacePolicy = {},
  onProgress = () => {},
}) {
  const network = mintStore.state.network;
  const networkConfig = mintStore.activeMintNetwork.value;

  try {
    const { MODEL_REQUIREMENTS } = await import('../skills/flagship.js');
    const rights = mintLicenseStatus(generation, MODEL_REQUIREMENTS);
    if (!rights.allowed) throw new Error(rights.reason);
    if (!title?.trim()) throw new Error('Enter a title before minting.');
    if (!(inferenceType in CONTENT_TYPE_MAP)) throw new Error('Unsupported media type.');
    validateMintFormat(inferenceType, contentType);
    const contentBytes = await resolveMintMediaBytes(content, contentType);
    if (!CONFIG.contentNFT?.economy?.factoryAddress) throw new Error('Mint is not configured on the selected network yet.');
    // ─── Level gate: check if user can mint this content type ────────
    await checkAllLevels();
    const { canMint, levelRequired, reason } = canMintContentType(inferenceType);
    if (!canMint) {
      return { success: false, error: `${levelRequired} required. ${reason}`, levelBlocked: true };
    }

    if (!ethers.isAddress(CONFIG.contentNFT?.economy?.factoryAddress || '') || CONFIG.contentNFT.economy.factoryAddress === ethers.ZeroAddress) throw new Error('Mint is not configured on the selected network yet.');

    // Prepare locally before any uploads or wallet transactions. A 3D mint
    // must not proceed without a valid portable model and its playable page.
    let portable = null;
    if (inferenceType === 'object') {
      onProgress('upload', 'Preparing the 3D model and its playable page...', 3);
      if (content !== generation.threeCode) throw new Error('The selected 3D source does not match its metadata. Reopen the selected asset.');
      // The 3D exporter and three.js are fetched only when a 3D work is minted.
      const { buildPortableAsset } = await import('./portableAsset.service.js');
      portable = await buildPortableAsset({ code: generation.threeCode, title, kind: generation.assetKind || generation.type, brief: prompt || '',
        time: generation.time, weather: generation.weather, onProgress: message => onProgress('upload', message, 4) });
      contentType = 'application/javascript';
    }

    // ─── Pre-flight: use the configured economy chain ─────────────────────
    onProgress('upload', 'Preparing...', 5);
    await switchNetwork(ECONOMY_NETWORK_KEY);

    // ─── Stage 1: Upload content to IPFS ──────────────────────────────
    onProgress('upload', 'Uploading content to IPFS...', 10);

    const provider = getEip1193Provider();
    if (!provider) {
      throw new Error('Wallet not connected. Please connect your wallet first.');
    }

    // Initialize storage (Pinata — no wallet needed, just API key)
    storageService.disconnect();
    await storageService.initStorage(provider);

    const promptHash = ethers.keccak256(ethers.toUtf8Bytes(prompt || ''));
    const contentSafety = inferContentSafety({ generation, prompt, title, description });
    const modelProvenance = generation.modelProvenance || generation.model_provenance || generation.provenance || null;
    const modelDataset = modelProvenance?.dataset || {};
    const modelAttribution = modelProvenance?.attribution || {};
    const modelDataOwners = Array.isArray(modelDataset.dataOwnerWallets)
      ? modelDataset.dataOwnerWallets
      : Array.isArray(modelAttribution.dataOwnerWallets)
        ? modelAttribution.dataOwnerWallets
        : [];
    const marketplace = {
      discoverable: marketplacePolicy.discoverable === true && contentSafety.discoverabilityAllowed,
      requestedDiscoverable: marketplacePolicy.discoverable === true,
      blockedReason: marketplacePolicy.discoverable === true && !contentSafety.discoverabilityAllowed
        ? contentSafety.reason
        : '',
      purchaseChannels: ['opensea'],
    };
    const rawContributionManifest = generation.contribution || buildContributionManifest({
      id: inferenceId || `mint-${Date.now()}`,
      assetType: inferenceType || generation.type || 'content',
      role: 'creator',
      prompt,
      output: typeof content === 'string' ? content.slice(0, 1000) : `${contentType || 'binary'} content`,
      parents: generation.contributionParents || generation.parents || [],
      metadata: {
        model: generation.model || null,
        pipeline: generation.pipeline || null,
        source: generation.source || null,
      },
    });
    const contributionManifest = {
      ...rawContributionManifest,
      visibility: marketplace.discoverable ? 'publishable' : rawContributionManifest.visibility || 'private',
      permissions: {
        ...(rawContributionManifest.permissions || {}),
        publishable: marketplace.discoverable,
        trainingAllowed: marketplacePolicy.trainingMaterial === true,
        commercialAllowed: rawContributionManifest.permissions?.commercialAllowed === true,
        royaltyBearing: marketplacePolicy.trainingMaterial === true || rawContributionManifest.permissions?.royaltyBearing === true,
      },
    };
    const bonzaiUtility = generation.bonzaiUtility || buildBonzaiUtilitySnapshot({
      assetType: inferenceType || generation.type || 'content',
      role: contributionManifest.role || 'creator',
      contribution: contributionManifest,
      parents: contributionManifest.parents,
      action: 'mint',
    });
    const attribution = {
      creator: (await (new ethers.BrowserProvider(provider)).getSigner()).address,
      platform: CONFIG.treasury.address,
    };
    const trainingMaterial = buildTrainingMaterialPolicy({
      requested: marketplacePolicy.trainingMaterial === true,
      contributionManifest: modelProvenance
        ? {
          ...contributionManifest,
          royaltyRoute: modelDataOwners.map((wallet) => ({
            wallet,
            role: 'model_training_data_owner',
            weight: 1,
          })),
          permissions: {
            ...(contributionManifest.permissions || {}),
            royaltyBearing: true,
            trainingAllowed: marketplacePolicy.trainingMaterial === true,
          },
        }
        : contributionManifest,
      creator: attribution.creator,
    });

    let glbArtifact = null;
    if (portable) {
      onProgress('upload', 'Uploading GLB model to IPFS...', 10);
      glbArtifact = { ...await uploadGLBArtifact({ bytes: portable.glb,
        uploadContent: (args) => storageService.uploadContent(args), generation, attribution }), sha256: await sha256Hex(portable.glb) };
    }

    let contentReceipt;
    onProgress('upload', 'Uploading content to IPFS...', 12);
    contentReceipt = await storageService.uploadContent({
      data: contentBytes, contentType,
      generation: {type:generation.type, model:generation.model, promptHash,
        timestamp:generation.timestamp, parameters:generation.parameters}, attribution,
    });

    if (!/^(ipfs|ar):\/\//.test(contentReceipt?.url || '')) throw new Error('Storage did not return a permanent media URI.');
    onProgress('upload', 'Content uploaded to IPFS', 30);

    // ─── Stage 1a: the scene as one page that plays anywhere (3D) ────
    let viewerReceipt = null;
    let portableFiles = null;
    if (portable) {
      onProgress('upload', 'Uploading the playable page...', 31);
      viewerReceipt = await storageService.uploadContent({
        data: portable.page,
        contentType: 'text/html',
        generation: { type: `playable-${portable.kind}`, model: generation.model, timestamp: generation.timestamp || Date.now() },
        attribution,
      });
      if (!/^(ipfs|ar):\/\//.test(viewerReceipt?.url || '')) throw new Error('Storage did not return a permanent address for the playable page.');
      portableFiles = {
        model: { ...glbArtifact, facts: portable.facts },
        source: { uri: contentReceipt.url, type: 'application/javascript', name: 'source.js', size: contentBytes.byteLength, sha256: await sha256Hex(contentBytes) },
        play: { uri: viewerReceipt.url, type: 'text/html', name: portable.pageName || 'play.html', size: portable.page.byteLength, sha256: await sha256Hex(portable.page) },
      };
    }

    // ─── Stage 1b: Branded thumbnail (non-image content) ────────────
    let brandedImageReceipt = null;
    let mediaPlayerReceipt = null;
    const modelSlug = toModelSlug(generation.model);

    if (!contentType.startsWith('image/') || generation.nftArtwork?.themeId) {
      // Publish the same artwork shown in the tokenization review.
      try {
        onProgress('upload', 'Generating thumbnail...', 32);
        let thumbBuf;
        let thumbMime = 'image/png';
        // Images remain original; other types use an identifiable collection cover.
        const textContent = inferenceType === 'text' ? (typeof content === 'string' ? content : '') : null;
        thumbBuf = await renderNFTCover({ inferenceType, textContent, generation, title, customThumbnail });
        onProgress('upload', 'Uploading thumbnail...', 34);
        brandedImageReceipt = await storageService.uploadContent({
          data: thumbBuf,
          contentType: thumbMime,
          generation: { type: 'nft-thumbnail', model: modelSlug, timestamp: Date.now() },
          attribution,
        });
      } catch (e) {
        throw new Error('The token artwork could not be published. Please retry before tokenizing.');
      }
    }

    // ─── Stage 1d: Media player for audio / video ───────────────────
    if (!contentType.startsWith('image/')) {
      if (contentType.startsWith('audio/')) {
        onProgress('upload', 'Uploading audio player...', 36);
        const playerHtml = buildAudioPlayer(contentReceipt.url, brandedImageReceipt?.url, title || prompt);
        const playerBuf = new TextEncoder().encode(playerHtml);
        mediaPlayerReceipt = await storageService.uploadContent({
          data: playerBuf,
          contentType: 'text/html',
          generation: { type: 'audio-player', model: modelSlug, timestamp: Date.now() },
          attribution,
        });
      } else if (contentType.startsWith('video/')) {
        onProgress('upload', 'Uploading video player...', 36);
        const playerHtml = buildVideoPlayer(contentReceipt.url, brandedImageReceipt?.url, title || prompt);
        const playerBuf = new TextEncoder().encode(playerHtml);
        mediaPlayerReceipt = await storageService.uploadContent({
          data: playerBuf,
          contentType: 'text/html',
          generation: { type: 'video-player', model: modelSlug, timestamp: Date.now() },
          attribution,
        });
      }
    }

    // ─── Stage 2: Build & upload metadata ────────────────────────────
    onProgress('metadata', 'Uploading metadata...', 40);

    // Standard ERC-721 JSON metadata
    // A level or a game is shown by what it is: the page that plays it. An object
    // is shown by its model, which every marketplace turns round; its page is attached.
    // Use ipfs:// URIs (not HTTP gateway URLs) so metadata is gateway-agnostic
    const animationUrl = portable
      ? (portable.kind === 'object' ? glbArtifact.uri : viewerReceipt.url)
      : mediaPlayerReceipt
        ? mediaPlayerReceipt.url
        : undefined;
    const portableSummary = portableFiles ? portableManifest({ kind: portable.kind, title, engine: portable.engine,
      holderUse: marketplacePolicy.holderUse !== false, ...portableFiles }) : null;

    // image priority: actual image content > branded fallback
    const imageUrl = contentType.startsWith('image/') && !generation.nftArtwork?.themeId
      ? contentReceipt.url
      : brandedImageReceipt?.url || undefined;

    console.log(`[ContentNFT] Metadata name: "${title}", type: "${generation.type}"`);
    const inspectorMetadata = {
      prompt: prompt || generation.prompt || generation.question || '',
      negativePrompt: generation.negativePrompt || generation.negative_prompt || '',
      outputText: inferenceType === 'text' ? content : generation.outputText || generation.answer?.text || '',
      systemPrompt: generation.systemPrompt || '',
      model: generation.model || modelSlug,
      pipeline: generation.pipeline || '',
      parameters: generation.parameters || generation.params || {},
      hardware: generation.hardware || null,
      networkMode: generation.networkMode || null,
      peerId: generation.peerId || null,
      source: generation.source || null,
      elapsed: generation.elapsed || generation.elapsedMs || null,
      tokensUsed: generation.tokensUsed || null,
      tokensPerSecond: generation.tokensPerSecond || generation.tokPerSec || null,
      width: generation.width || generation.parameters?.width || null,
      height: generation.height || generation.parameters?.height || null,
      steps: generation.steps || generation.parameters?.steps || null,
      seed: generation.seed ?? generation.parameters?.seed ?? null,
    };
    const metadata = {
      name: title || `${generation.type || 'Untitled'} #${Date.now().toString(36)}`,
      description: description || `AI-generated ${generation.type || 'content'} by BonzAI`,
      image: imageUrl,
      animation_url: animationUrl,
      // A 3D work's website is the page where anyone plays it.
      external_url: generation.hfRepo
        ? `https://huggingface.co/${generation.hfRepo}`
        : (portableSummary && webPlayPageUrl(portableSummary.play.uri)) || 'https://bonzai.sh',
      attributes: [
        { trait_type: 'Generation Type', value: generation.type || 'unknown' },
        ...(generation.assetKind ? [{ trait_type: '3D Asset Kind', value: generation.assetKind }] : []),
        ...(portableSummary ? [{ trait_type: 'Portable', value: 'glTF model, playable page and source' }] : []),
        { trait_type: 'Model', value: modelSlug },
        { trait_type: 'Platform', value: 'BonzAI' },
        ...(generation.tokensPerSecond ? [{ trait_type: 'Tokens Per Second', value: String(generation.tokensPerSecond) }] : []),
        ...(generation.elapsedMs ? [{ trait_type: 'Generation Time (ms)', value: String(generation.elapsedMs) }] : []),
        ...(generation.hfRepo ? [{ trait_type: 'HuggingFace Repository', value: generation.hfRepo }] : []),
        ...(modelProvenance ? [{ trait_type: 'Model Provenance', value: 'BonzAI Proof-of-Contribution' }] : []),
        ...(modelDataOwners.length ? [{ trait_type: 'Training Data Owners', value: String(modelDataOwners.length) }] : []),
        { trait_type: 'Marketplace Discoverable', value: marketplace.discoverable ? 'Yes' : 'No' },
        { trait_type: 'Training Material', value: trainingMaterial.eligible ? 'Yes' : 'No' },
        { trait_type: 'Content Safety', value: contentSafety.nsfw ? 'NSFW' : 'SFW' },
      ],
      properties: {
        nftArtwork: generation.nftArtwork || null,
        ...(portableSummary ? {
          model: portableSummary.model,
          interactive_viewer: portableSummary.play.uri,
          portable: portableSummary,
          exportNotes: portableSummary.limits,
        } : {}),
        files: portableSummary
          ? [portableSummary.model, portableSummary.source, portableSummary.play]
          : [{ uri: contentReceipt.url, type: contentType, name: 'original', role: 'original', size: contentBytes.byteLength, sha256: await sha256Hex(contentBytes) },
            ...(mediaPlayerReceipt ? [{ uri: mediaPlayerReceipt.url, type: 'text/html', name: 'player.html', role: 'play' }] : [])],
        license: rights.licenses,
        generationMetadata: generation.metadata || {},
        mediaDetails: {music:generation.musicParams || null, language:generation.language || null, voiceGender:generation.voiceGender || null},
        assetKind: generation.assetKind || null,
        projectManifest: generation.projectManifest || null,
        marketplace,
        trainingMaterial,
        contentSafety,
        provenance: {
          ...(generation.threeCode ? { threeCode: generation.threeCode } : {}),
          transactionId: contentReceipt.transactionId,
          contentUrl: contentReceipt.url,
          promptHash,
          model: modelSlug,
          generationType: generation.type,
          timestamp: generation.timestamp || Date.now(),
          inspector: inspectorMetadata,
          contribution: contributionManifest,
          bonzaiUtility,
          modelProvenance,
          collectiveOwnership: modelProvenance
            ? {
              mode: 'proof-of-contribution',
              dataset: modelDataset,
              attribution: modelAttribution,
              dataOwnerWallets: modelDataOwners,
              revenuePlan: modelAttribution.revenuePlan || null,
            }
            : null,
          ...(generation.tokensPerSecond ? { tokensPerSecond: String(generation.tokensPerSecond) } : {}),
          ...(generation.elapsedMs ? { elapsedMs: generation.elapsedMs } : {}),
          ...(generation.hfRepo ? { hfRepo: generation.hfRepo } : {}),
        },
      },
    };

    // Fallback: if no image and no animation, use content URL directly
    if (!/^(ipfs|ar):\/\//.test(metadata.image || '')) throw new Error('The token artwork needs a permanent storage URI.');

    const metadataReceipt = await storageService.uploadMetadata(metadata, {
      type: 'metadata',
      model: modelSlug,
    }, attribution);

    if (!/^(ipfs|ar):\/\//.test(metadataReceipt?.url || '')) throw new Error('Storage did not return a permanent metadata URI.');
    onProgress('metadata', 'Metadata uploaded', 55);

    // ─── Stage 3: Mint on-chain ──────────────────────────────────────
    onProgress('mint', `Minting on ${networkConfig.label}...`, 65);

    const mintResult = await mintOnEconomyChain({
      transactionId: contentReceipt.transactionId,
      model: generation.model || 'unknown',
      tokenURI: metadataReceipt.url,
      onProgress,
      inferenceType,
      expectedWallet: attribution.creator,
    });

    onProgress('mint', 'Minted successfully!', 85);

    // ─── Stage 4: Update inference store ─────────────────────────────
    onProgress('finalize', 'Updating records...', 90);

    const nftData = {
      tokenId: mintResult.tokenId,
      contractAddress: mintResult.contractAddress,
      transactionHash: mintResult.transactionHash,
      chainId: networkConfig.chainId,
      explorerUrl: mintResult.explorerUrl,
      standard: networkConfig.standard,
      network: network,
      transactionId: contentReceipt.transactionId,
      ...(glbArtifact ? { modelUrl: glbArtifact.uri, modelContentType: glbArtifact.type, interactiveViewerUrl: viewerReceipt?.url, playUrl: viewerReceipt?.url, portable: portableSummary,
        webPlayUrl: webPlayUrl({ chainId: networkConfig.chainId, contractAddress: mintResult.contractAddress, tokenId: mintResult.tokenId }) } : {}),
      contentUrl: contentReceipt.gatewayUrl,
      metadataUrl: metadataReceipt.gatewayUrl,
      marketplaceUrl: openseaAssetUrl(networkConfig.chainId, mintResult.contractAddress, mintResult.tokenId),
      marketplace,
      trainingMaterial,
      contentSafety,
      contribution: contributionManifest,
      bonzaiUtility,
    };

    if (inferenceType && inferenceId) {
      try { await markAsMinted(inferenceType, inferenceId, nftData); }
      catch (error) { nftData.localRecordWarning = 'Mint confirmed onchain, but the local record could not be updated.'; }
    }

    // Mirror the mint to the SQL web3 cache (Phase 7b). Best-effort —
    // the dashboard reads from this cache to render mint history without
    // touching the chain. Failures here don't fail the user-visible mint.
    try {
      await window.electronAPI?.db?.web3?.mintUpsert?.({
        chainId: networkConfig.chainId,
        contractAddress: mintResult.contractAddress,
        tokenId: String(mintResult.tokenId),
        contentType: inferenceType || null,
        ownerWallet: mintResult.recipient || mintResult.minter || null,
        generationId: inferenceId || null,
        ipfsCid: contentReceipt.cid || contentReceipt.transactionId || null,
        txHash: mintResult.transactionHash,
        metadataUrl: metadataReceipt.gatewayUrl,
        marketplaceUrl: nftData.marketplaceUrl,
        marketplaceDiscoverable: marketplace.discoverable,
        trainingAllowed: trainingMaterial.trainingAllowed,
        contributionHash: contributionManifest.contentHash || null,
        mintedAt: Date.now(),
      });
    } catch (e) { console.warn('[ContentNFT] mint mirror to SQL failed:', e?.message); }

    onProgress('finalize', 'Complete!', 100);

    return {
      success: true,
      ...nftData,
      inferenceId,
    };
  } catch (error) {
    console.error('[ContentNFT] Mint failed:', error);
    return {
      success: false,
      error: error.message || 'Minting failed',
      transactionHash: error.transactionHash || null,
      confirmationPending: !!error.transactionHash,
    };
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// ETHEREUM MINTING (ERC-721)
// ═══════════════════════════════════════════════════════════════════════════

async function mintOnEconomyChain({ transactionId, model, tokenURI, onProgress, inferenceType, expectedWallet }) {
  const factoryAddress = CONFIG.contentNFT?.economy?.factoryAddress;
  if (!factoryAddress) {
    throw new Error('Mint is not configured on the selected network yet.');
  }

  // Use the configured economy network.
  await switchNetwork(ECONOMY_NETWORK_KEY);

  onProgress('mint', 'Preparing transaction...', 68);
  const signer = await getSigner();
  const userAddress = await signer.getAddress();
  if (!expectedWallet || userAddress.toLowerCase() !== expectedWallet.toLowerCase()) throw new Error('Wallet changed after publication review. Reopen Mint with the intended wallet.');

  // Get or create the user's collection via factory
  let collectionAddress = _cachedCollectionAddress;
  if (!collectionAddress || _cachedCollectionOwner !== userAddress) {
    const factory = new ethers.Contract(factoryAddress, FACTORY_ABI, signer);

    // Check if user already has a collection
    collectionAddress = await factory.getCollection(userAddress);

    if (collectionAddress === ethers.ZeroAddress) {
      onProgress('mint', 'Creating your collection...', 69);
      const createTx = await factory.getOrCreateCollection('BonzAI Collection');
      await confirmedReceipt(createTx);
      collectionAddress = await factory.getCollection(userAddress);
      console.log('[ContentNFT] Created collection at:', collectionAddress);
    }

    // Cache for future mints
    _cachedCollectionAddress = collectionAddress;
    _cachedCollectionOwner = userAddress;
  }

  const contract = new ethers.Contract(collectionAddress, BASE_CONTENT_ABI, signer);

  const contentType = CONTENT_TYPE_MAP[inferenceType] ?? 0;

  // Read the exact fee for this media type from the collection contract.
  let mintFee;
  try {
    mintFee = await contract.mintFees(contentType);
  } catch {
    throw new Error('Could not verify the current Mint fee. Try again when the network is available.');
  }

  onProgress('mint', 'Confirm transaction in your wallet...', 72);

  if ((await (await getSigner()).getAddress()).toLowerCase() !== expectedWallet.toLowerCase()) throw new Error('Wallet changed. Review the mint again.');
  const tx = await contract.mint(transactionId, model, tokenURI, contentType, { value: mintFee });
  console.log('[ContentNFT] Ethereum mint tx sent:', tx.hash);

  onProgress('mint', 'Waiting for confirmation...', 78);
  const receipt = await confirmedReceipt(tx);

  // Parse ContentMinted event for tokenId
  let tokenId = null;
  for (const log of receipt.logs) {
    if (log.address && log.address.toLowerCase() !== collectionAddress.toLowerCase()) continue;
    try {
      const parsed = contract.interface.parseLog({ topics: log.topics, data: log.data });
      if (parsed && parsed.name === 'ContentMinted') {
        tokenId = parsed.args.tokenId.toString();
        break;
      }
    } catch {
      // Not our event
    }
  }

  if (tokenId === null) {
    const unresolved = new Error('The transaction confirmed, but the asset identifier could not be read. Check the transaction in your explorer; do not Mint again.');
    unresolved.transactionHash = receipt.hash;
    throw unresolved;
  }
  return {
    tokenId,
    recipient: userAddress,
    contractAddress: collectionAddress,
    transactionHash: receipt.hash,
    explorerUrl: `${CONFIG.networks[ECONOMY_NETWORK_KEY].explorer}/tx/${receipt.hash}`,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// HELPERS
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Convert a model display name to a URL-safe slug.
 * "Qwen3.5 9B DeepSeek V4 Flash" → "qwen3.5-9b-deepseek-v4-flash"
 * "Mistral Small 3.2 24B" → "mistral-small-3.2-24b"
 * "GPT-OSS 120B" → "gpt-oss-120b"
 */
function toModelSlug(name) {
  if (!name) return 'unknown';
  return name
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9.\-]/g, '');
}

// ═══════════════════════════════════════════════════════════════════════════
// FETCH NFT 3D CODE
// ═══════════════════════════════════════════════════════════════════════════

/**
 * Fetch the Three.js code from a minted 3D NFT's on-chain metadata.
 *
 * @param {string} tokenId - The NFT token ID
 * Query the configured economy-chain collection.
 * @returns {Object|null} { code, prompt } or null if not found
 */
export async function fetchNFT3DCode(tokenId) {
  try {
    // ERC-721: call tokenURI on Ethereum
    const contractAddress = CONFIG.contentNFT?.economy?.contractAddress;
    if (!contractAddress) throw new Error('Content NFT contract not configured');

    const provider = new ethers.JsonRpcProvider(CONFIG.networks[ECONOMY_NETWORK_KEY].rpc);
    const contract = new ethers.Contract(
      contractAddress,
      ['function tokenURI(uint256 tokenId) view returns (string)'],
      provider,
    );
    const metadataUrl = await contract.tokenURI(tokenId);

    // Fetch metadata JSON from whichever gateway answers
    const metadata = await (await fetchPermanent(metadataUrl)).json();

    // Extract threeCode from provenance
    const threeCode = metadata?.properties?.provenance?.threeCode;
    if (!threeCode) return null;

    const prompt = metadata?.description || '';

    return { code: threeCode, prompt };
  } catch (err) {
    console.error('[ContentNFT] Failed to fetch NFT 3D code:', err);
    throw err;
  }
}

// ═══════════════════════════════════════════════════════════════════════════
// EXPORT
// ═══════════════════════════════════════════════════════════════════════════

export const contentNFTService = {
  mintContent,
  fetchNFT3DCode,
};

export default contentNFTService;
