import {test} from 'node:test';
import assert from 'node:assert/strict';
import {navigationQuestion} from '../src/navigation-question.ts';

test('local navigation questions and action exclusions',()=>{
 const cases=[
  ['잡담, 오늘 기븐 어때?',undefined],['스탐아, 너 기분은 좀 어때?',undefined],
  ['다음 행선지가 어디지?','destination'],['다음 목적찌 알려조','destination'],
  ['Chat, are you bord?',undefined],['왜 맨날 경유야?',undefined],
  ['앞으로 어디 어디 들러?','remainingRoute'],['다음에 뭐 해?','task'],
  ['수량 18로 변경',undefined],['다시 요청하지 마',undefined],['다음 목적지 삭제',undefined],
  ['적재 완료',undefined],['커피 주문해',undefined]
 ] as const;
 for(const [phrase,topic] of cases)assert.equal(navigationQuestion(phrase),topic,phrase);
});
