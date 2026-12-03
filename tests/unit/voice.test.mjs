import { test } from 'node:test';
import assert from 'node:assert/strict';
import { Voice } from '../../src/voice.js';

globalThis.SpeechSynthesisUtterance = class {
  constructor(text) {
    this.text = text;
  }
};
const fakeSynth = () => ({ spoken: [], speak(u) { this.spoken.push(u.text); }, cancel() {}, getVoices: () => [] });

test('say reports whether it actually spoke (rate limit)', () => {
  const synth = fakeSynth();
  const v = new Voice({ synth });
  v.enabled = true;
  assert.equal(v.say('Turn left', 0), true);
  assert.equal(v.say('Background too dark', 1000), false);
  assert.equal(v.say('Background too dark', 2600), true);
  assert.deepEqual(synth.spoken, ['Turn left', 'Background too dark']);
});

test('say returns false while voice is off', () => {
  const v = new Voice({ synth: fakeSynth() });
  assert.equal(v.say('Hold still', 0), false);
});
