import test from 'node:test';
import assert from 'node:assert/strict';
import { activeMs, clockEnd, isQuiet, quietEnd, slowSeconds, validQuietHours } from '../src/draft-time.mjs';

const hour = 3600000;
const east = {start:'22:00', end:'06:00', timeZone:'America/New_York'};
const utc = {...east, timeZone:'UTC'};
const at = (time: string) => Date.parse('2027-01-02T'+time+'Z');

test('one daily window, minute precision and a named time zone', () => {
  assert.deepEqual(slowSeconds,[3600,7200,14400,28800,43200,86400]);
  for (const zone of ['UTC', 'America/New_York', 'Asia/Kathmandu', 'Pacific/Honolulu']) {
    assert.ok(validQuietHours({...east, timeZone:zone}));
  }
  for (const value of [null, false, [], {}, {...east,extra:true}, {...east,start:east.end},
    {...east,start:'2:00'}, {...east,end:'03:60'}, {...east,start:'24:00'}, {...east,end:null},
    {...east,timeZone:'US/Unknown'}, {...east,timeZone:'+09:00'}]) assert.equal(validQuietHours(value), false);
  assert.throws(() => clockEnd(at('03:00'),hour,{...utc,start:utc.end}), RangeError);
  assert.throws(() => clockEnd(at('01:00'),Infinity,utc), RangeError);
});

test('midnight wrap, exact boundaries, partial minutes, and a voluntary night pick', () => {
  assert.equal(isQuiet(at('21:59:59.999'),utc),false);
  assert.equal(isQuiet(at('22:00'),utc),true);
  assert.equal(quietEnd(at('00:01'),utc),at('06:00'));
  assert.equal(quietEnd(at('06:00'),utc),null);
  assert.equal(clockEnd(at('21:00'),hour,utc),at('06:00')+24*hour);
  assert.equal(clockEnd(at('21:00')-1,hour,utc),at('22:00')-1);
  assert.equal(clockEnd(at('21:00')+1,hour,utc),at('06:00')+24*hour+1);
  assert.equal(clockEnd(at('02:00'),hour,utc),at('07:00'));
  assert.equal(activeMs(at('23:39')-24*hour,at('03:00'),utc),0);
  assert.equal(activeMs(at('21:15'),at('07:30')+24*hour,utc),2.25*hour);
  assert.equal(clockEnd(at('02:00'),hour),at('03:00'));
  assert.equal(clockEnd(at('02:00'),0,utc),at('06:00'));
});

test('the same instant in a fractional-offset zone and a daytime window', () => {
  const nepal = {start:'09:15',end:'11:00',timeZone:'Asia/Kathmandu'};
  assert.equal(isQuiet(at('03:29'),nepal),false);
  assert.equal(quietEnd(at('03:30'),nepal),at('05:15'));
  assert.equal(clockEnd(at('03:00'),hour,nepal),at('05:45'));
});

test('local overnight boundaries survive both daylight saving changes, skipped and repeated hours', () => {
  const d = Date.parse;
  assert.equal(quietEnd(d('2027-03-14T03:00Z'),east),d('2027-03-14T10:00Z'));
  assert.equal(quietEnd(d('2027-11-07T02:00Z'),east),d('2027-11-07T11:00Z'));
  assert.equal(clockEnd(d('2027-03-14T06:45Z'),hour,{...east,start:'02:00'}),d('2027-03-14T10:45Z'));
  const repeated={...east,start:'01:30'};
  assert.equal(quietEnd(d('2027-11-07T05:45Z'),repeated),d('2027-11-07T06:00Z'));
  assert.equal(clockEnd(d('2027-11-07T05:45Z'),hour,repeated),d('2027-11-07T11:30Z'));
});

test('active time is conserved across multiple nights for every clock size', () => {
  for (const q of [utc,east,{...east,start:'01:37',end:'09:51'}]) {
    for (const start of [at('23:00'),Date.parse('2027-03-13T18:47:35.851Z'),Date.parse('2027-11-06T22:34Z')]) {
      for (const seconds of slowSeconds) {
        const duration = seconds*1000;
        const end = clockEnd(start,duration,q);
        assert.equal(isQuiet(end,q),false);
        assert.equal(activeMs(start,end,q),duration);
        const mid = start+Math.trunc(duration/2);
        assert.equal(clockEnd(mid,activeMs(mid,end,q),q),end);
      }
    }
  }
});
