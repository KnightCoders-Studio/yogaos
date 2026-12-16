import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePreviewScale } from '../src/lib/preview-scale.ts';

test('landscape, portrait, square and custom compositions fit without cropping', () => {
  for (const [width,height] of [[1920,1080],[1080,1920],[1080,1080],[1234,2000]]) {
    for (const [availableWidth,availableHeight] of [[900,360],[300,240],[1200,700]]) {
      const scale=calculatePreviewScale(availableWidth,availableHeight,width,height);
      assert.ok(width*scale<=availableWidth+0.0001);
      assert.ok(height*scale<=availableHeight+0.0001);
      assert.ok(scale>0);
    }
  }
});

test('shrinking the preview recomputes scale while preserving ratio', () => {
  const wide=calculatePreviewScale(900,600,1080,1920);
  const narrow=calculatePreviewScale(300,180,1080,1920);
  assert.ok(narrow<wide);
  assert.equal((1080*narrow)/(1920*narrow),1080/1920);
  assert.equal(calculatePreviewScale(0,180,1080,1920),0);
  assert.equal(calculatePreviewScale(1000,1000,100,100),2);
});
