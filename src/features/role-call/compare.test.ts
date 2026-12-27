import { expect, test } from 'vitest';
import { compareReply } from './compare';

test('normalizes the spoken form without accepting missing or negated words', () => {
  expect(compareReply('hi joe YES i am by the bikes', "Hi, Jo. Yes, I’m by the bikes.").distance).toBe(0);
  expect(compareReply('Okay, I will call at 4.', "OK. I'll call at four.").distance).toBe(0);
  expect(compareReply("I can talk", "I can't talk").distance).toBe(1);
  expect(compareReply("The door's locked", 'The door is locked.').distance).toBe(0);
  expect(compareReply("The door isn't locked", 'The door is locked.').distance).toBeGreaterThan(0);
  expect(compareReply('yes', "Yes, I'm by the bikes.").distance).toBeGreaterThan(0);
  expect(compareReply('...', 'Yes').distance).not.toBe(0);
});

test('locates substitutions, omissions, additions and repeated words', () => {
  const diff = compareReply('I am by the bags', "I'm by the bikes.");
  expect(diff.heard.filter(w => !w.matched).map(w => w.text)).toEqual(['bags']);
  expect(diff.expected.filter(w => !w.matched).map(w => w.text)).toEqual(['bikes']);
  expect(compareReply('at six', 'at seven six').expected[1]?.matched).toBe(false);
  expect(compareReply('at at six', 'at six').heard.filter(w => !w.matched)).toHaveLength(1);
  expect(compareReply('I go', "I'll go").expected[0]?.matched).toBe(false);
});

test('distinguishes a missing ending from a wrong final word after a missed contraction', () => {
  const target = "Hi Eli, it's Jo. Are you at the hall?";
  expect(compareReply('hi Eli is Joe are you', target).cutShort).toBe(true);
  expect(compareReply('hi Eli is Joe are you at the home', target).cutShort).toBe(false);
  expect(compareReply('I am by the', "I'm by the bikes").cutShort).toBe(true);
});

test('only accepts listed alternatives in the flexible mode', () => {
  const reply = "I'm next to the bikes.";
  expect(compareReply(reply, "I'm by the bikes.").distance).toBeGreaterThan(0);
  expect(compareReply(reply, "I'm by the bikes.", [reply]).distance).toBe(0);
});
