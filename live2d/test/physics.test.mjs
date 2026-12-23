import test from 'node:test';import assert from 'node:assert/strict';import {dropTime,sampleDrop} from '../physics.mjs';
test('collision time follows ballistic height, not a fixed duration',()=>{
 assert.ok(Math.abs(dropTime(24)-.219089)<1e-5);assert.ok(Math.abs(dropTime(144)-.536656)<1e-5);
 for(const h of [0,24,144,220]){let t=dropTime(h);assert.equal(sampleDrop(h,t).phase,'impact');assert.equal(sampleDrop(h,t).height,0);assert.equal(sampleDrop(h,t+1).phase,'idle');}
});
test('height never penetrates floor and squash stays bounded on a range of drops',()=>{
 for(let h of [20,50,120,220])for(let i=0;i<300;i++){const p=sampleDrop(h,i/60);assert.ok(p.height>=0);assert.ok(p.squash>=0&&p.squash<=.19);}
});
test('zero-height drop and invalid gravity return safe states',()=>{assert.equal(sampleDrop(0,1).phase,'idle');assert.throws(()=>dropTime(120,0));});
