/* TV 플레이어 설정
 * API_URL: 관리 콘솔(Apps Script 웹앱) 배포 주소 (…/exec). 비워 두면 sample.json 으로 재생.
 * REFRESH_MINUTES: 재생목록을 다시 받는 간격(분). 승인한 홍보물이 이 시간 안에 TV에 뜬다.
 * DEFAULT_SECONDS: 한 장을 보여 주는 기본 시간(초).
 */
window.PLAYER_CONFIG = {
  API_URL: 'https://script.google.com/macros/s/AKfycbyZdUjvdrX_js2EgvThemoi4jEVYVq8ZbFcoxUxRbHZwyQxYuKSJQTi3vzGMJWK4mYiRw/exec',
  REFRESH_MINUTES: 2,
  DEFAULT_SECONDS: 15
};
