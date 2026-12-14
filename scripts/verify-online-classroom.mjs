import assert from 'node:assert/strict';
import classroomModule from '../apps/api/dist/modules/bookings/online-classroom.service.js';

process.env.NODE_ENV = 'development';

const { OnlineClassroomService } = classroomModule;
const service = new OnlineClassroomService({});
const now = Date.now();
const session = {
  id: 'test-meeting',
  status: 'IN_PROGRESS',
  startTimestamp: new Date(now - 60_000),
  endTimestamp: new Date(now + 5 * 60_000),
};

function claims(token) {
  return JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8'));
}

const student = await service.issueAccess(session, 'student-test', 'Test Student', false);
const instructor = await service.issueAccess(session, 'staff-test', 'Test Instructor', true);
assert.equal(student.serverUrl, 'ws://localhost:7880');
assert.equal(claims(student.token).name, 'Test Student');
assert.deepEqual(claims(student.token).video.canPublishSources, ['camera', 'microphone']);
assert.deepEqual(claims(instructor.token).video.canPublishSources, ['camera', 'microphone', 'screen_share', 'screen_share_audio']);
assert.equal(claims(instructor.token).video.room, 'yogaos-class-test-meeting');

const response = await fetch('http://127.0.0.1:7880', { signal: AbortSignal.timeout(5000) });
assert.equal(response.status, 200, 'LiveKit server must be reachable');
console.log('PASS: student and instructor meeting permissions; LiveKit reachable');
