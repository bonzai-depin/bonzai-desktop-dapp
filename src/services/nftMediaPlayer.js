import { IPFS_GATEWAYS, gatewayUrls, ipfsPath } from './ipfsGateways.js';
const escape = value => String(value || '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
function mediaURL(value) {
  if (!value) return '';
  const url = gatewayUrls(value)[0] ?? String(value);
  if (!/^https?:\/\//i.test(url)) throw new Error('Media requires a public playback URL.');
  return escape(url);
}
// A file on IPFS is named in the page by its content address as well, so the page
// can ask the gateway it was opened from, then the others, when one does not answer.
const held = value => { const path = ipfsPath(value); return path ? ` data-ipfs="${escape(path)}"` : ''; };
function player(kind, source, poster, title) {
  const name = escape(title || `BonzAI ${kind}`);
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${name}</title>
<style>*{box-sizing:border-box}html,body{margin:0;width:100%;height:100%;background:#050c15;color:#f7f3e9;font:16px system-ui}main{height:100%;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;padding:${kind === 'audio' ? '16px' : '0'}}img{display:block;width:100%;height:calc(100% - 76px);object-fit:contain;min-height:0}audio{width:min(100%,600px);flex-shrink:0}video{width:100%;height:100%;object-fit:cover;object-position:center}main{position:relative}.play-toggle{position:absolute;right:16px;bottom:72px;z-index:2;width:44px;height:44px;border:1px solid #ffffff55;border-radius:50%;background:#172332;color:white;cursor:pointer;font-size:20px}</style></head><body><main aria-label="${name}">
${kind === 'audio' ? `${poster ? `<img src="${mediaURL(poster)}"${held(poster)} alt="${name}">` : `<p>${name}</p>`}<audio controls preload="metadata" src="${mediaURL(source)}"${held(source)} aria-label="Play ${name}"></audio>` : `<video controls playsinline preload="metadata" src="${mediaURL(source)}"${held(source)}${poster ? ` poster="${mediaURL(poster)}"` : ''} aria-label="Play ${name}"></video>`}
<button class="play-toggle" type="button" aria-label="Play preview">▶</button>
<p class="playback-error" role="status" style="position:absolute;left:16px;bottom:16px;margin:0;max-width:70%;background:#172332;color:white"></p>
</main><script>
const media=document.querySelector('audio,video'),button=document.querySelector('.play-toggle');
function sync(){button.textContent=media.paused?'▶':'■';button.setAttribute('aria-label',media.paused?'Play preview':'Stop preview');}
const status=document.querySelector('.playback-error');
button.addEventListener('click',async()=>{status.textContent='';if(!media.paused){media.pause();media.currentTime=0;}else{try{if(media.error)media.load();await media.play();}catch{status.textContent='Playback could not start. Check the connection and try again.';button.setAttribute('aria-label','Retry playback');return;}}sync();});
const gateways=${JSON.stringify(IPFS_GATEWAYS)};
const at=location.href.indexOf('/ipfs/'),sub=location.hostname.split('.ipfs.');
function addresses(held){const parts=held.split('/'),cid=parts.shift();const own=at>0?[location.href.slice(0,at+6)+held]:sub.length===2?['https://'+cid+'.ipfs.'+sub[1]+'/'+parts.join('/')]:[];return [...new Set(own.concat(gateways.map(g=>g+held)))];}
for(const node of document.querySelectorAll('[data-ipfs]')){const list=addresses(node.dataset.ipfs);let at=list.indexOf(node.getAttribute('src'));if(at!==0){at=0;node.src=list[0];}
 node.addEventListener('error',()=>{if(at+1<list.length){node.src=list[++at];if(node===media)media.load();}else if(node===media){status.textContent='Media could not load. Check the connection and try again.';button.setAttribute('aria-label','Retry playback');}});}
if(!media.dataset.ipfs)media.addEventListener('error',()=>{status.textContent='Media could not load. Check the connection and try again.';button.setAttribute('aria-label','Retry playback');});
media.addEventListener('play',sync);media.addEventListener('pause',sync);media.addEventListener('ended',()=>{media.currentTime=0;sync();});
</script></body></html>`;
}
export const buildAudioPlayer = (source, poster, title) => player('audio', source, poster, title);
export const buildVideoPlayer = (source, poster, title) => player('video', source, poster, title);
