import test from 'node:test';
import assert from 'node:assert/strict';
import {mediaMenuPosition} from '../src/lib/media-menu-position.ts';
test('media menu aligns below its trigger when space is available',()=>{
 const p=mediaMenuPosition({left:300,right:332,top:100,bottom:132},{width:1200,height:800},180);
 assert.equal(p.left,76);assert.equal(p.top,138);assert.equal(p.width,256);
});
test('media menu flips above a low trigger and stays inside viewport edges',()=>{
 const p=mediaMenuPosition({left:20,right:52,top:700,bottom:732},{width:1200,height:800},180);
 assert.equal(p.left,8);assert.equal(p.top,514);
});
test('media menu fits narrow screens and limits oversized content',()=>{
 const p=mediaMenuPosition({left:180,right:212,top:10,bottom:42},{width:240,height:200},500);
 assert.equal(p.width,224);assert.equal(p.left,8);assert.equal(p.top,8);assert.equal(p.maxHeight,184);
});
