/** 아이템의 이름과 설명. 순서는 ItemKind(스프라이트 시트의 열)와 같다. */
export const ITEM_INFO: readonly { name: string; effect: string; toast: string }[] = [
  { name: '버블 실드', effect: '피격 1회 방어 (최대 3개)', toast: '실드 충전' },
  { name: '소형화', effect: '피격 판정 절반', toast: '소형화: 판정 절반' },
  { name: '소나 펄스', effect: '주변 탄 제거', toast: '소나: 주변 탄 제거' },
  { name: '해일', effect: '모든 탄 제거', toast: '해일: 모든 탄 제거' },
  { name: '한류', effect: '탄 속도 절반', toast: '한류: 탄 감속' },
  { name: '먹물', effect: '탄의 조준이 빗나감', toast: '먹물: 조준 방해' },
  { name: '미끼', effect: '탄이 미끼를 노림', toast: '미끼: 탄 유인' },
  { name: '부스터', effect: '이동 속도 증가', toast: '부스터: 가속' },
];
