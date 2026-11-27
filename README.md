# 한 달 한 권 독서 챌린지

참여자가 로그인 없이 링크로 들어와 매일 독서를 인증하고, 서로의 기록과 달성현황·발전기금을 볼 수 있는 페이지입니다.

- 페이지: `docs/` (GitHub Pages) — https://y2j1004-run.github.io/007.readingbooks_challenge/
- 데이터: Firebase Firestore (`members` 컬렉션), 보안 규칙은 `firestore.rules`
- `index.html` (루트)은 claude.ai Artifact 버전 소스입니다.

## 챌린지 규칙
- 매일 최소 10페이지 읽고 완료 인증 / 한 달에 책 한 권
- 마지막주 토요일 달리기모임 후 커피·소감 나누기(1h)
- 발전기금: 미인증 하루 1,000원, 한 달 책 미완독 5,000원

## Firebase 설정 (처음 한 번, 약 10분)

1. https://console.firebase.google.com 에서 **프로젝트 추가** (Google Analytics 는 꺼도 됩니다).
2. **Build → Firestore Database → 데이터베이스 만들기**
   - 위치: `asia-northeast3 (서울)` 권장, **프로덕션 모드**로 시작.
3. Firestore 의 **규칙** 탭에 이 저장소의 `firestore.rules` 내용을 그대로 붙여넣고 **게시**.
4. **Build → Authentication → 시작하기 → 로그인 방법 → 익명** 을 **사용 설정**.
   (참여자가 계정을 만드는 게 아니라, 브라우저를 구분하는 용도입니다.)
5. **Authentication → 설정 → 승인된 도메인** 에 `y2j1004-run.github.io` 추가.
6. **프로젝트 설정(톱니바퀴) → 내 앱 → 웹(</>) 앱 추가** → 나오는 `firebaseConfig` 값을
   `docs/firebase-config.js` 에 붙여넣고 커밋. (이 값은 공개돼도 괜찮습니다.)

## 참여자 안내
- 링크로 들어와 **이름 + 4자리 PIN** 으로 참여합니다.
- 다른 폰/PC 에서는 "이미 참여했어요"에서 이름을 고르고 PIN 을 입력하면 내 기록을 이어서 씁니다.
- 내 기록은 PIN 을 아는 사람만 고칠 수 있고, 모든 기록은 링크를 가진 누구나 볼 수 있습니다.

## 관리
- PIN 을 잊은 경우: Firestore 콘솔에서 `pins/<참여자 id>` 문서를 열어 PIN 을 확인해 알려 주세요.
- 잘못된 기록 정리: Firestore 콘솔에서 `members/<참여자 id>` 문서를 직접 수정/삭제할 수 있습니다.
