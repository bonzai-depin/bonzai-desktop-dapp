/**
 * The commit each language-model repository on Hugging Face is downloaded at, from one model-info request per
 * repository on 2026-12-11 (https://huggingface.co/api/models/<repo>, its "sha"). A branch moves: under a catalog
 * file's name it can serve other bytes, or none. A commit serves what the catalog names. Every file the catalog names,
 * each part of a multi-part model included, was found in its repository's listing at that commit.
 *
 * The media models' repositories are pinned by the server (src/server/diffuser.py, HUB_REVISIONS). Ornith's two
 * repositories now answer as ornith-ai/...: the Hub redirects the old names, and installed copies keep their files.
 */
export const LLM_HUB_REVISIONS = Object.freeze({
  "barozp/gemma-4-21b-a4b-it-REAP-GGUF": "38df2280f60cf07226f81ce3daaa7d2c42896334",
  "bartowski/NousResearch_Hermes-4-14B-GGUF": "0693c8f45031215d6734406947e6b43d1b3ee0de",
  "DavidAU/Qwen3.8-27B-TURBO-Fable-Cold-Fusion-735-882-Heretic-Uncensored-NEO-CODER-MAX-MTP-GGUF": "656cb7ad4d195117c79944ff077a534cd4714819",
  "deepreinforce-ai/Ornith-1.0-35B-GGUF": "383064f72a1ef3087b779f268d3ca117eb989aac",
  "deepreinforce-ai/Ornith-1.0-9B-GGUF": "3296bc7a404871a72ac3f1903f561459c09b5c17",
  "Edge-Quant/Nanbeige4.1-3B-Q4_K_M-GGUF": "e43eda3d0c718b51e989a318e58b0bd7383e290b",
  "Jackrong/Qwen3.5-9B-DeepSeek-V4-Flash-GGUF": "e842f7426b567ec1e335d5cc348f4c86cdcf1453",
  "lmstudio-community/Meta-Llama-3.1-8B-Instruct-GGUF": "8601e6db71269a2b12255ebdf09ab75becf22cc8",
  "mistralai/Ministral-3-14B-Reasoning-2512-GGUF": "fe3b038f30334729263d860d5dadbaa34e0f2a18",
  "mistralai/Ministral-3-3B-Instruct-2512-GGUF": "eb599d408350ea2bb60452cb86be7c7b2fc28227",
  "mradermacher/NemoMix-Unleashed-12B-Heretic-GGUF": "4b83ce32f84014172762a335496ef6486d4b169f",
  "nomic-ai/nomic-embed-text-v1.5-GGUF": "0188c9bf409793f810680a5a431e7b899c46104c",
  "Qwen/Qwen2.5-Coder-7B-Instruct-GGUF": "13fb94bfda8c8cf22497dc57b78f391a9acb426a",
  "unsloth/Devstral-Small-2-24B-Instruct-2512-GGUF": "6e458b8add42681bfd023de5eab93637694aaf82",
  "unsloth/diffusiongemma-26B-A4B-it-GGUF": "f4183a2c7a354128d02545752303c4354d165bf0",
  "unsloth/gemma-3-12b-it-GGUF": "d15e4c7dc21dc55d56bf8549db57a71ad8a2a35d",
  "unsloth/gemma-3-1b-it-GGUF": "f0b45be0aac41bd6a100a4b5734cad5f67255bfb",
  "unsloth/gemma-4-31B-it-GGUF": "c1ac76e99d5513b141e8adde7288b85c3f9c32ec",
  "unsloth/GLM-4.7-Flash-GGUF": "0d32489ecb9db6d2a4fc93bd27ef01519f95474d",
  "unsloth/GLM-5.1-GGUF": "3238253553497e969f3144fda297dac98b99dbbe",
  "unsloth/GLM-5.2-GGUF": "abc55e72527792c6e77069c99b4cb7de16fa9f23",
  "unsloth/gpt-oss-120b-GGUF": "ff1a82da6ad466e32284fa3d2b86694db3204789",
  "unsloth/gpt-oss-20b-GGUF": "d449b42d93e1c2c7bda5312f5c25c8fb91dfa9b4",
  "unsloth/Inkling-2-Mini-GGUF": "8078d149286eec7193795413b9e0643da6d11fa1",
  "unsloth/Kimi-K2.5-GGUF": "386fed8b054275941d6a495a9a7010fbf31b560d",
  "unsloth/Kimi-K2.6-GGUF": "47c7cab1e440dd9fcfc57c469e4737983408a6f2",
  "unsloth/Llama-4-Maverick-17B-128E-Instruct-GGUF": "41032e5471dd6ea5b349062d978626215d6c5bba",
  "unsloth/Llama-4-Scout-17B-16E-Instruct-GGUF": "72a6853f56a66dc13a3a4b6bdc9cf7ee4c364b47",
  "unsloth/MiniMax-M2.5-GGUF": "7c50dca0e5592483ad308ecffc876aecac725660",
  "unsloth/MiniMax-M2.7-GGUF": "d2a05ccf69491b03db0cc40b335aec14bdaf7198",
  "unsloth/MiniMax-M3-GGUF": "abdce34b5ab2e7dd9260130415c01a1f25561210",
  "unsloth/Ministral-3-8B-Instruct-2512-GGUF": "3731507ec3e867db16d620f73e14d689125758f4",
  "unsloth/Mistral-Small-3.2-24B-Instruct-2506-GGUF": "b750ec2299225e492f1bd27cab88a0a595fa848f",
  "unsloth/Nemotron-3-Nano-30B-A3B-GGUF": "9ad8b366c308f931b2a96b9306f0b41aef9cd405",
  "unsloth/NVIDIA-Nemotron-3-Nano-4B-GGUF": "8e81be55c5aa3d63bb82b6ceec62d50805d9e1bb",
  "unsloth/Phi-4-mini-instruct-GGUF": "78eb92a46fc37e6b524df991ed9aca9bc6aa7b80",
  "unsloth/Qwen2.5-VL-32B-Instruct-GGUF": "918ea092ea8e819c43a49cbd795fa5c916032cd7",
  "unsloth/Qwen2.5-VL-7B-Instruct-GGUF": "68bb8bc4b7df5289c143aaec0ab477a7d4051aab",
  "unsloth/Qwen3-1.7B-GGUF": "d7f544eead698dbd1f15126ef60b45a1e1933222",
  "unsloth/Qwen3-Coder-Next-GGUF": "ce09c67b53bc8739eef83fe67b2f5d293c270632",
  "unsloth/Qwen3.5-0.8B-MTP-GGUF": "cf8a611f6ed2c2060046219a19f12cd3d5ecd67c",
  "unsloth/Qwen3.5-122B-A10B-MTP-GGUF": "907becb33103ab66b23da06a2dc74a5fca0583bd",
  "unsloth/Qwen3.5-27B-MTP-GGUF": "88fb5663d646bc78e1140648e8d8cb7d3e849908",
  "unsloth/Qwen3.5-2B-MTP-GGUF": "e05864f8066d874d5f85aaff007ae57a2a7d1efe",
  "unsloth/Qwen3.5-35B-A3B-MTP-GGUF": "63af8373893a7a73c6dfcb84cb63d815981da5e0",
  "unsloth/Qwen3.5-397B-A17B-MTP-GGUF": "e08f4bb263a9fd9b53cabaf042f9892a6423685b",
  "unsloth/Qwen3.5-4B-MTP-GGUF": "86835bf9949e4d14d6860f7910b1340ad4f271a9",
  "unsloth/Qwen3.5-9B-MTP-GGUF": "9716a636ee4bddc3fed678220b7a33dd2a4160ae",
  "unsloth/Qwen3.6-27B-MTP-GGUF": "5cb35eb3dcbf52dbce5f87dbc64df6aaffadcace",
  "unsloth/Qwen3.6-35B-A3B-MTP-GGUF": "5bc3e238d916f48a861bac2f8a1990a0e9b7e98d",
  "unsloth/Qwen4-35B-A3B-GGUF": "3260a77d6f04ad2a5b227b1915b6a1d148140fad",
});

/**
 * A file of a language-model repository, at its pinned commit. A repository the table does not list throws: its file
 * would come from a moving branch.
 */
export function hubFileUrl(repo, file) {
  const revision = LLM_HUB_REVISIONS[repo];
  if (!revision) throw new Error(`${repo} has no pinned commit in LLM_HUB_REVISIONS`);
  return `https://huggingface.co/${repo}/resolve/${revision}/${file}`;
}
