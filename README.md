# 花 Planner

Google 로그인과 Turso 동기화를 지원하는 React/Vite 플래너입니다. 할 일·폴더·메모는 로컬에 즉시 캐시되고, 로그인한 사용자별로 Turso에 동기화됩니다.

## 주간 플래너 저장

로그인한 상태에서 상단의 주간 플래너를 선택하거나 `/weekly.html`을 엽니다. 주간 메모, 요일별 할 일·완료 상태·메모, 입력 중인 내용과 ‘잊지 말 것’ 목록이 계정별로 저장됩니다.

- `/api/weekly`는 기존 Clerk 접근 정책과 Turso 연결을 사용합니다. 최초 인증 요청에서 `weekly_planner_state` 테이블을 생성합니다. 한 계정의 주간 기록 전체를 2,000,000바이트까지 하나의 문서로 관리해 여러 주에 걸친 자동 이월도 한 번에 저장합니다.
- 입력하면 계정·탭별 임시 기록을 브라우저에 남기고, 입력을 멈춘 뒤 약 0.6초 후 서버로 보냅니다. 화면이 보이는 동안 5초 간격으로 버전을 확인합니다. 화면 복귀나 재연결 시에도 확인하며, 입력 중인 칸의 변경은 포커스가 벗어나면 반영합니다.
- 서버가 먼저 바뀌면 마지막 공통 버전을 기준으로 할 일의 제목·완료 여부·날짜, 메모, 초안을 비교합니다. 같은 할 일의 자동 이월은 고유 ID를 기준으로 합칩니다. 메모는 줄 수가 같고 서로 다른 줄을 수정한 경우 자동으로 합칩니다.
- 수정이 겹치면 상단의 **변경사항 확인**에서 두 내용을 비교합니다. 삭제와 수정이 겹친 경우에도 선택할 수 있습니다. 할 일은 둘 다 남길 수 있고 메모와 초안은 직접 합칠 수 있습니다. **나중에 확인**을 선택해도 서버에 저장된 양쪽 내용은 유지됩니다. 확인이 필요한 칸을 제외하고 계속 편집할 수 있습니다.
- 저장 전 버전은 SQLite 트리거가 같은 트랜잭션에서 `weekly_planner_history`에 보관합니다. **기록 백업**에서 현재 기록과 계정별 최근 30개 이전 버전을 JSON으로 내려받을 수 있습니다. 파일을 받으면 필요한 내용을 확인해 직접 옮길 수 있습니다. 자동으로 기존 기록을 교체하지 않습니다.
- 연결이 끊기면 재접속 시 저장을 재시도합니다. **기기에만 저장됨** 상태에서 브라우저 데이터를 지우면 서버에 전송하지 못한 기록이 사라질 수 있습니다. 저장 공간 부족 안내가 뜨면 창을 닫기 전에 현재 기록을 내려받으세요.
- `npm run dev:local`은 브라우저 저장 전용입니다. 이 모드의 기록은 로그인한 계정으로 가져오지 않습니다. `npm run dev:r2`는 별도 개발 DB와 캐시를 사용합니다.

## Design Method

- StyleSeed lock: `STYLESEED.md`
- Effective rules: `.styleseed/effective-rules.md`
- Rule set: `consumer-service x product-ui x productivity x list x calm-consumer x none`

## Commands

```bash
npm install
npm test
npm run test:e2e
npm run build
```

`npm run test:e2e`는 로컬 플래너 모드의 Vite 서버를 자동으로 실행하고 Playwright 시나리오를 검증합니다.

## 로컬에서 전체 연동 테스트

### 1. Turso DB 생성

```bash
brew install tursodatabase/tap/turso
turso auth signup
turso db create hwa-planner
turso db show hwa-planner --url
turso db tokens create hwa-planner
```

Turso 연결 문서: https://docs.turso.tech/sdk/ts/reference

### 2. Clerk에서 Google 로그인 활성화

1. Clerk에서 앱을 생성합니다.
2. **SSO connections**에서 Google을 활성화합니다.
3. 개발 인스턴스의 Publishable Key와 Secret Key를 복사합니다.

Clerk Vite 문서: https://clerk.com/docs/react/getting-started/quickstart

Clerk Google 연결: https://clerk.com/docs/guides/configure/auth-strategies/social-connections/google

### 3. 환경변수 설정

`.env.local`이 아직 없을 때만 샘플을 복사합니다.

```bash
test -f .env.local || cp .env.example .env.local
```

기존 `.env.local`이 있다면 내용을 덮어쓰지 말고 아래 Clerk/Turso 키만 추가해 주세요.

```dotenv
VITE_CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_PUBLISHABLE_KEY=pk_test_...
CLERK_SECRET_KEY=sk_test_...
TURSO_DATABASE_URL=libsql://...
TURSO_AUTH_TOKEN=...
CLERK_AUTHORIZED_PARTIES=http://localhost:3000
ALLOWED_USER_EMAILS=owner@example.com,second-owner@example.com
```

`CLERK_SECRET_KEY`와 `TURSO_AUTH_TOKEN`에는 `VITE_` 접두어를 붙이지 마세요. `VITE_` 값은 브라우저 번들에 노출됩니다.

### 4. Vite + Vercel Functions 실행

```bash
npm run dev:vercel
```

`http://localhost:3000` 접속 후 Google로 로그인하면 됩니다. `planner_state` 테이블은 첫 API 요청 시 자동으로 생성됩니다.

### 기존 브라우저 데이터 업데이트

로그인한 사용자의 Turso 데이터가 비어 있고 브라우저에 기존 `flower-planner-state` 데이터가 있을 때만 **DB 업데이트** 버튼이 활성화됩니다. 업데이트가 성공하면 기존 키는 `localStorage`에서 삭제되며, 실패하면 다시 시도할 수 있도록 그대로 유지됩니다.

## 외부 서비스 없이 UI만 테스트

```bash
npm run dev:local
```

`http://127.0.0.1:5173` 접속 후 기존 `localStorage` 모드로 폴더·할 일·메모 UI를 테스트할 수 있습니다. 이 모드는 Turso 동기화를 테스트하지 않습니다.

## Vercel 배포 설정

Vercel 프로젝트의 Production/Preview/Development 환경변수에 `.env.example`의 값을 등록합니다.

- `CLERK_AUTHORIZED_PARTIES`에 실제 도메인을 추가합니다.
- Clerk 프로덕션 인스턴스에서 Google OAuth Client ID/Secret을 연결합니다.
- `ALLOWED_USER_EMAILS`에 접근을 허용할 기본 이메일 주소를 쉼표로 구분해 등록합니다. 비교할 때 대소문자와 앞뒤 공백은 무시합니다.
- 로그인과 가입 단계부터 막으려면 Clerk Dashboard의 **Restrictions → Allowlist**도 활성화하고 같은 이메일 주소를 등록합니다.
- `ALLOWED_USER_EMAILS`가 비어 있을 때만 기존 `OWNER_CLERK_USER_ID` 단일 사용자 제한을 사용합니다. 두 값이 모두 비어 있으면 로그인한 사용자마다 독립된 planner 행을 갖습니다.

API는 요청에서 보낸 사용자 정보를 신뢰하지 않습니다. Clerk가 검증한 세션의 `userId`와 Clerk Backend API가 반환한 기본 이메일 주소를 확인한 뒤, 해당 `userId`만 Turso 키로 사용합니다.

Clerk 접근 제한 문서: https://clerk.com/docs/guides/secure/restricting-access

Clerk Backend 사용자 조회 문서: https://clerk.com/docs/reference/backend/user/get-user

## 도식화 작업실

상단 Studio를 열면 폴더와 관계없이 모든 도식화가 ‘내 작업’에 표시됩니다. 기존 플래너에서 할 일의 티셔츠 버튼을 누르면 그 할 일에 연결된 도식화만 볼 수 있습니다. 이 상태에서 새 도식화를 만들면 해당 할 일에 연결됩니다. 작업 카드의 더보기에서 ‘할 일 연결’을 선택해 연결을 바꾸거나 해제할 수 있습니다. 폴더나 할 일을 지워도 도식화는 ‘내 작업’에 남습니다.

- 로컬 미리보기는 `npm run dev:local`로 실행합니다. 로그인 계정과 분리된 브라우저 IndexedDB를 사용합니다. 주소, 포트 또는 프로필을 변경하면 다른 저장소가 열립니다.
- 이전 Studio에서 내려받은 JSON(v1, v3)은 ‘새 도식화’의 ‘편집 파일 열기’로 가져옵니다. 새 ID를 부여하므로 원본을 덮어쓰지 않습니다. ‘내보내기’에서 JSON을 백업하거나 PNG, JPG, PDF로 저장할 수 있습니다. 새 도형과 반팔 템플릿은 이전 편집기에서 지원하지 않습니다.
- 템플릿을 선택한 뒤 캔버스의 옷을 클릭하면 앞뒷면 원단 색상을 바꿀 수 있습니다. 다른 색상을 별도 보관하려면 작업을 복제합니다. ‘이미지’에서 사진 두 장을 선택하면 나란히 배치됩니다. 치수선은 실측값을 직접 입력합니다.
- 도형, 지시선, 텍스트를 선택하고 ‘복사’와 ‘붙여넣기’ 또는 `⌘/Ctrl+C`, `⌘/Ctrl+V`를 사용합니다. 같은 탭에서 작업실을 벗어나기 전까지 다른 도식화에도 붙여넣을 수 있습니다. 지시선의 선을 끌면 글자와 화살촉이 함께 움직입니다.
- 사각형, 원·타원, 단추의 내부 색은 ‘채우기’에서, 텍스트와 지시선 글자의 배경은 ‘배경색’에서 고릅니다. ‘채우기 없음’을 선택하면 투명해집니다. 텍스트 입력창에서도 배경색을 지정하고 미리 볼 수 있습니다.
- 로그인 모드에서는 편집할 때 기기에 저장하고 편집을 1.5초 동안 멈추면 서버와 자동 동기화합니다. 작업실을 열거나 복귀할 때, 목록을 수정할 때, 동기화를 누를 때도 서버와 동기화합니다. 다른 기기에서 열기 전에 ‘동기화됨’을 확인합니다. 충돌 시 기기본을 복제한 뒤 서버본을 받을 수 있습니다.
- 휴지통에서는 작업을 복원하거나 여러 개를 골라 ‘선택 삭제’할 수 있습니다. 검색 중에는 검색 결과만 선택할 수 있습니다. 검색어를 지우면 ‘전체 삭제’가 표시됩니다. 확인창에서 ‘영구 삭제’를 누르면 작업실에서 복원할 수 없습니다.
- 로그인한 경우 서버에서 휴지통 상태와 버전이 일치하는 작업만 영구 삭제합니다. 다른 기기가 삭제를 반영할 수 있도록 서버에 작업 ID와 버전, 삭제 표시를 남깁니다. 미전송 변경이 있는 기기에서는 ‘기기 복사본 보관’으로 편집 내용을 살릴 수 있습니다.
- 서버는 기존 Clerk 접근 제어와 Turso 설정을 사용합니다. `/api/studio`에서 `studio_projects`, 이미지 전송 시 `studio_images`를 생성합니다. 이미지별로 사용자 내 중복을 제거하고 Base64 데이터 URL을 900,000자씩 최대 32개로 나눕니다. 이미지 외 요청 본문은 3,000,000바이트까지입니다. 초과 시 기기본을 JSON으로 백업하세요. 작업을 영구 삭제해도 다른 작업이 같은 이미지를 참조할 수 있어 별도로 저장된 이미지 조각과 R2 객체는 삭제하지 않습니다.
- Canvas 엔진은 TheTamna-Studio 3e36630을 기반으로 합니다. Source Han Sans KR 라이선스는 public/studio/LICENSE.txt에 있습니다.

### Studio 이미지 저장소와 기존 데이터 보호

기본값은 `VITE_STUDIO_R2=off`, `STUDIO_R2_ENABLED=false`입니다. 로컬 전용 모드는 R2를 사용하지 않습니다. 기존 플래너와 Studio의 DB 스키마를 변경하거나 기존 작업을 R2로 일괄 이전하는 절차는 없습니다.

| 구분 | 기존 작업 | R2로 생성한 작업 |
| --- | --- | --- |
| 브라우저 | `hwa-studio:<scope>` | `hwa-studio-r2:<scope>` |
| API | `/api/studio` | `/api/studio-r2` |
| Turso | `studio_projects`, `studio_images` | `studio_r2_projects` |
| 이미지 | 기존 분할 형식 | 비공개 버킷의 계정별 원본과 미리보기 |

- `off`에서는 기존 저장소만 표시합니다. R2 데이터를 삭제하지 않습니다.
- `new`에서는 로그인 후 새로 만든 작업과 JSON 가져오기로 생성한 새 작업만 R2에 저장합니다. 기존 작업의 편집, 이름 변경, 복제, 휴지통 이동, 복구 및 미전송분 재시도는 해당 작업의 원래 저장소에서 처리합니다.
- `existing`은 신규 R2 저장을 중단하는 복귀 모드입니다. 두 저장소를 계속 표시하고 기존 R2 작업의 수정·동기화를 지원합니다. 새 작업은 기존 방식으로 생성합니다. 서버 쪽 R2 연결은 유지하세요.
- R2에서 새로 받은 작업은 목록에서 미리보기와 편집 데이터를 받고 원본은 처음 열 때 받습니다. 원본을 내려받기 전에는 오프라인에서 해당 작업을 열 수 없습니다. 작업 중 저장은 IndexedDB에 먼저 수행합니다. 동기화 실패 시 자동으로 다른 저장소에 복사하지 않습니다. 연결을 복구하고 작업실의 동기화 버튼으로 재시도하세요.
- 이미지 한 장의 앱 한도는 32 MiB이며 편집 데이터 요청 한도는 3,000,000바이트입니다. 같은 사용자 내에서 동일한 원본을 재사용합니다. 업로드를 마치지 못한 파일, 교체된 이미지 및 휴지통의 파일을 자동 삭제하지 않습니다. 버킷 전체에 수명 주기로 만료를 설정하면 사용 중인 파일을 잃을 수 있습니다.

#### 로컬 R2 개발 서버

`npm run dev:r2`로 실행한 뒤 [개발 앱](http://127.0.0.1:3000)에서 로그인합니다. 이 명령은 Vite와 인증된 API를 같은 프로세스에서 실행하며 `.env.development.local`에 지정한 별도 Turso DB와 `hwa-studio-dev` 버킷만 허용합니다. 기존 DB와 주소나 토큰이 일치하면 시작을 중단합니다. 서버 키는 브라우저에 전달하지 않습니다. 설정을 바꾼 뒤에는 서버를 다시 시작합니다.

개발 모드에서 `new` 또는 `existing`을 사용하면 로그인 계정의 브라우저 저장 키도 분리합니다. 기존 플래너의 자동 가져오기를 건너뛰므로 개발 DB가 비어 있으면 새 플래너로 열립니다. `npm run dev:local`은 R2를 사용하지 않으며 `npm run dev:vercel`은 Vercel의 별도 환경 설정을 사용할 수 있습니다.

#### 별도 테스트 환경에서 도입하는 순서

1. 테스트 전용 Turso DB와 비공개 R2 Standard 버킷을 준비합니다. 운영 DB나 기존 파일이 있는 버킷을 테스트 대상으로 사용하지 않습니다. 원본과 DB를 함께 백업하고 복구 가능 여부를 확인합니다.
2. 버킷 하나에 한정된 읽기·쓰기 키를 서버의 `R2_ACCOUNT_ID`, `R2_BUCKET`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`로 설정합니다. 서버의 `STUDIO_R2_ENABLED=true`로 API를 켭니다. 계정 인증과 앱의 접근 허용 정책을 그대로 적용합니다.
3. [R2 CORS](https://developers.cloudflare.com/r2/buckets/cors/)에 실제 앱 출처만 지정합니다. GET, PUT과 Content-Type, If-None-Match 요청 헤더를 허용하고 Content-Length 응답 헤더를 노출합니다. 서버가 발급하는 [서명 URL](https://developers.cloudflare.com/r2/api/s3/presigned-urls/)은 5분간 유효합니다. URL 전체를 로그에 남기지 마세요.
4. 테스트 빌드에서만 `VITE_STUDIO_R2=new`를 설정합니다. 브라우저에서 두 장의 이미지로 프로젝트를 생성하고 다른 기기에서 재열기, JSON 백업, 네트워크 중단 후 재시도, 계정 분리를 확인합니다. R2 연결 후 최초 인증된 목록 요청에서 전용 테이블이 생성됩니다.
5. 복귀 시험 시 `VITE_STUDIO_R2=existing`으로 다시 빌드합니다. 두 저장소의 기존 작업과 미전송분이 모두 보이는지 확인합니다. R2 작업이 남아 있으면 서버 키나 버킷을 제거하지 않습니다.

`node --test tests/studio-r2.test.mjs`는 메모리 SQLite와 모의 버킷을 사용합니다. `tests/storage-isolation.spec.mjs`는 별도 브라우저 프로필의 IndexedDB에서 동일 ID 충돌과 복귀를 검증합니다. 실제 버킷 연결을 검증하는 테스트는 아닙니다.
