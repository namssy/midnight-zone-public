/**
 * 닉네임 금칙어 검사. 욕설, 비하·혐오 표현, 선정적인 말이 들어간 닉네임을 거른다.
 *
 * 게임 규칙과는 무관하다 (규칙 버전에 영향을 주지 않는다). 서버가 판정의 기준이고,
 * 웹은 입력하는 자리에서 바로 알려 주기 위해 같은 함수를 쓴다.
 *
 * 한계: 목록에 있는 말만 거른다. 작정하고 돌려 쓴 표현은 통과할 수 있고, 그런 기록은
 * 관리 CLI로 숨긴다 (설계 8.6절). 반대로 낱말 안에 우연히 들어간 경우도 거른다
 * (예: "시발점"). 닉네임은 다른 것으로 정하면 되므로, 놓치는 쪽보다 막는 쪽을 택한다.
 */

/** 숫자로 글자를 흉내 낸 표기를 되돌린다 (영어 낱말용). */
const LEET: Readonly<Record<string, string>> = {
  '0': 'o',
  '1': 'i',
  '3': 'e',
  '4': 'a',
  '5': 's',
  '7': 't',
  '8': 'b',
};

/** 한글 금칙어. 사이에 끼운 공백, 숫자, 기호는 지우고 비교한다. */
const KOREAN: readonly string[] = [
  // 욕설
  '씨발',
  '시발',
  '씨바',
  '씨팔',
  '시팔',
  '쓰발',
  '씨빨',
  '씨벌',
  '시벌',
  '씹',
  '좆',
  '좃',
  '존나',
  '졷',
  '개새',
  '개색',
  '개세',
  '새끼',
  '새키',
  '쌔끼',
  '색히',
  '병신',
  '븅신',
  '빙신',
  '등신',
  '지랄',
  '염병',
  '엿먹',
  '또라이',
  '미친놈',
  '미친년',
  '미친새',
  '닥쳐',
  '꺼져',
  '뒤져',
  '뒈져',
  '느금',
  '니애미',
  '니미',
  '애미',
  '엠창',
  '앰창',
  '쓰레기',
  '찐따',
  '호구새',
  // 초성 욕설
  'ㅅㅂ',
  'ㅆㅂ',
  'ㅂㅅ',
  'ㅈㄴ',
  'ㅈㄹ',
  'ㅈㄲ',
  'ㄲㅈ',
  'ㅁㅊ',
  'ㄷㅊ',
  'ㄴㄱㅁ',
  'ㄱㅅㄲ',
  'ㅗ',
  // 선정적
  '섹스',
  '쎅스',
  '섹쓰',
  'ㅅㅅ',
  '야동',
  '야설',
  '포르노',
  '자위',
  '보지',
  '자지',
  '잠지',
  '불알',
  '부랄',
  '후장',
  '정액',
  '강간',
  '성폭행',
  '성추행',
  '성희롱',
  '몰카',
  '창녀',
  '창년',
  '매춘',
  '원조교제',
  '딸딸',
  '페도',
  '젖꼭지',
  '유두',
  '빨통',
  // 비하·혐오
  '한남충',
  '김치녀',
  '된장녀',
  '맘충',
  '틀딱',
  '급식충',
  '일베',
  '메갈',
  '짱깨',
  '쪽바리',
  '깜둥이',
  '조센징',
  '장애인새',
  '애자',
  // 폭력·자해
  '자살',
  '살인',
  '죽여',
  '히틀러',
  '나치',
];

/** 영어 금칙어. 글자를 늘여 쓴 것(fuuuck)과 숫자 표기(sh1t)도 잡는다. */
const ENGLISH: readonly string[] = [
  'fuck',
  'fuk',
  'shit',
  'bitch',
  'asshole',
  'bastard',
  'cunt',
  'dick',
  'pussy',
  'penis',
  'vagina',
  'porn',
  'sex',
  'slut',
  'whore',
  'rape',
  'rapist',
  'nigger',
  'nigga',
  'faggot',
  'retard',
  'nazi',
  'hitler',
  'suicide',
  'boob',
  'tits',
  'dildo',
  'hentai',
  'pedo',
  'wank',
  'jizz',
  'sibal',
  'ssibal',
  'shibal',
  'byungsin',
  'gaesaekki',
];

/** 낱말의 각 글자가 한 번 이상 되풀이되는 것을 허용하는 정규식. */
const ENGLISH_PATTERN = new RegExp(
  ENGLISH.map((word) => [...word].map((letter) => `${letter}+`).join('')).join('|'),
);

/** 글자(문자)만 남긴다. 사이에 끼운 공백, 숫자, 밑줄, 하이픈이 사라진다. */
function lettersOnly(value: string): string {
  return value.replace(/[^\p{L}]/gu, '');
}

/** 금칙어가 들어 있으면 true. 형식(길이, 허용 문자)은 따로 검사한다. */
export function isNicknameBanned(nickname: string): boolean {
  // 전각 영문·숫자는 반각으로 바꾼다. NFKC는 쓰지 않는다: 초성 낱자(ㅅㅂ)까지 다른 글자로 바꿔 버린다.
  const lower = nickname
    .normalize('NFC')
    .replace(/[\uFF01-\uFF5E]/g, (char) => String.fromCharCode(char.charCodeAt(0) - 0xfee0))
    .toLowerCase();
  const stripped = lettersOnly(lower);
  for (const word of KOREAN) if (stripped.includes(word)) return true;
  if (ENGLISH_PATTERN.test(stripped)) return true;
  const unleet = lettersOnly(lower.replace(/[0134578]/g, (digit) => LEET[digit]!));
  return ENGLISH_PATTERN.test(unleet);
}
