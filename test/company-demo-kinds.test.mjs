import test from 'node:test';
import assert from 'node:assert/strict';
import {teamDemoKinds} from '../src/services/company/gettingStarted.js';
test('no team offers a demonstration; a rehearsal already stored keeps its walkthrough',()=>{
 for(const profile of ['hvac','grants','finance','general','hospitality','purchasing','creative'])assert.deepEqual(teamDemoKinds({workspace:{profile}}),[]);
 assert.deepEqual(teamDemoKinds({demoRun:true,demoResult:{kind:'billing'}}),['billing']);
 assert.deepEqual(teamDemoKinds({demoRun:true}),[]);
});
