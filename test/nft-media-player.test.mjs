import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {buildAudioPlayer,buildVideoPlayer} from '../src/services/nftMediaPlayer.js';
test('collectors can play media with native controls and an explicit play/stop toggle',()=>{
 const video=buildVideoPlayer('https://example.com/film.mp4','https://example.com/cover.png','A film');
 assert.match(video,/object-fit:cover;object-position:center/);assert.match(video,/<video controls playsinline/);assert.doesNotMatch(video,/display:none|autoplay/);
 const audio=buildAudioPlayer('https://example.com/music.wav','https://example.com/cover.png','Music');
 assert.match(audio,/<audio controls preload="metadata"/);assert.match(audio,/<img /);
});
test('titles and URLs cannot inject markup into standalone NFT players',()=>{
 const html=buildAudioPlayer('https://example.com/a?x=" onerror="alert(1)','https://example.com/poster.png','<script>alert("bad")</script>');
 assert.doesNotMatch(html,/ onerror="/);
 assert.match(html,/class="play-toggle"/);assert.match(html,/media.currentTime=0/);assert.match(html,/&lt;script&gt;/);
 assert.throws(()=>buildVideoPlayer('javascript:alert(1)',null,'Bad'),/public playback/);
 assert.match(buildVideoPlayer('ipfs://bafyexample/film.mp4',null,'Film'),/https:\/\/ipfs.io\/ipfs\/bafyexample\/film.mp4/);
});

// A token outlives any one gateway. The page names its media by content address and, when the gateway it
// started with does not answer, asks the one it was opened from and then the others, before it gives up.
function run(html, href) {
 const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
 const node=(attributes)=>{const listeners={};return {dataset:attributes.ipfs?{ipfs:attributes.ipfs}:{},src:attributes.src,paused:true,loads:0,listeners,
  getAttribute(name){return name==='src'?this.src:null;},setAttribute(){},addEventListener(type,fn){(listeners[type]??=[]).push(fn);},load(){this.loads++;},fail(){for(const fn of listeners.error??[])fn();}};};
 const read=tag=>{const found=html.match(new RegExp(`<${tag}[^>]*>`));if(!found)return null;return node({src:found[0].match(/ src="([^"]*)"/)?.[1],ipfs:found[0].match(/data-ipfs="([^"]*)"/)?.[1]});};
 const media=read('video')??read('audio'),poster=read('img'),button=node({}),status={textContent:''};
 const held=[media,poster].filter(item=>item?.dataset.ipfs);
 const document={querySelector:selector=>selector==='audio,video'?media:selector==='.play-toggle'?button:status,querySelectorAll:()=>held};
 vm.runInNewContext(script,{document,location:new URL(href),Set});
 return {media,poster,status};
}
test('the player script runs, and a file on IPFS is asked of each gateway in turn before the page gives up',()=>{
 const html=buildVideoPlayer('ipfs://bafyfilm',null,'Film');
 assert.match(html,/data-ipfs="bafyfilm"/);
 const direct=run(html,'https://example.org/player.html');
 assert.equal(direct.media.src,'https://ipfs.io/ipfs/bafyfilm','with no gateway of its own it starts with the first public one');
 direct.media.fail();assert.equal(direct.media.src,'https://dweb.link/ipfs/bafyfilm');assert.equal(direct.media.loads,1);assert.equal(direct.status.textContent,'');
 direct.media.fail();direct.media.fail();assert.match(direct.status.textContent,/could not load/,'only when every gateway has failed does it say so');
 // Opened through a gateway, it asks that gateway first: the one that evidently works for this visitor.
 assert.equal(run(html,'https://gateway.example/ipfs/bafypage').media.src,'https://gateway.example/ipfs/bafyfilm');
 assert.equal(run(html,'https://bafypage.ipfs.dweb.link/').media.src,'https://bafyfilm.ipfs.dweb.link/');
 const audio=run(buildAudioPlayer('ipfs://bafysong/track.mp3','ipfs://bafycover','Song'),'https://gateway.example/ipfs/bafypage');
 assert.equal(audio.media.src,'https://gateway.example/ipfs/bafysong/track.mp3');assert.equal(audio.poster.src,'https://gateway.example/ipfs/bafycover');
 // A plain web address is played as it is.
 const plain=run(buildVideoPlayer('https://example.com/film.mp4',null,'Film'),'https://example.org/');
 assert.equal(plain.media.src,'https://example.com/film.mp4');plain.media.fail();assert.match(plain.status.textContent,/could not load/);
});
