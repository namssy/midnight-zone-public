import { describe, expect, it } from 'vitest';
import { isNicknameBanned } from '../src/index.ts';

describe('isNicknameBanned', () => {
  it.each([
    '씨발',
    '시발롬',
    '개새끼',
    '병신',
    'ㅅㅂ',
    'ㅂㅅ임',
    'ㅗ',
    '좆밥',
    '지랄마',
    '섹스',
    '야동왕',
    '보지',
    '강간범',
    '창녀',
    '김치녀',
    '틀딱',
    '짱깨',
    '일베충',
    '자살각',
    '히틀러',
    'fuck',
    'FUCK',
    'Fuck you',
    'shit',
    'b1tch',
    'sh1t',
    'fuuuuck',
    'f u c k',
    'f_u-c_k',
    'nigger',
    'n1gga',
    'p0rn',
    'sexy',
    'asshole',
    'Hitler',
    'sibal',
  ])('rejects %s', (nickname) => {
    expect(isNicknameBanned(nickname)).toBe(true);
  });

  it('sees through spaces, digits and symbols put between the letters', () => {
    expect(isNicknameBanned('씨 발')).toBe(true);
    expect(isNicknameBanned('시1발')).toBe(true);
    expect(isNicknameBanned('병_신')).toBe(true);
    expect(isNicknameBanned('ㅅ-ㅂ')).toBe(true);
  });

  it('sees through full-width letters', () => {
    expect(isNicknameBanned('ｆｕｃｋ')).toBe(true);
  });

  it.each([
    '테스터',
    'Player1',
    '시바견',
    '고양이',
    '잠수정',
    '심해탐험가',
    '홍길동',
    'namssy',
    'class',
    'Niger',
    'pass1234',
    '바보',
    '초보',
    '12',
    'ㅋㅋㅋ',
    'ㅎㅎ',
    'God',
    'Top',
    'A',
    '같은이름',
    'Me',
    'keeper',
    'replayer',
    'Dickens'.replace('Dick', 'Dock'),
    '수박',
    '시간여행',
    '발자국',
    '새벽',
    '미소',
  ])('allows %s', (nickname) => {
    expect(isNicknameBanned(nickname)).toBe(false);
  });
});
