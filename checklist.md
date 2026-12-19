# 통합 어드민 디자인 개편 체크리스트

브랜치: `feat/admin-redesign` · 계획서: `~/.claude/plans/iridescent-painting-mountain.md`

## Phase 0 — 토큰/폰트

- [x] `nuxt.config.ts` components pathPrefix:false
- [x] `main.css` 디자인 토큰(red brand + 상태색 + warm neutral) + 폰트(Inter/Noto Sans KR)
- [x] `app.config.ts` primary=brand + success/warning/info 매핑

## Phase 1 — 컴포넌트 라이브러리 (원자 → 유기체 → 템플릿)

### 원자 (app/components/atoms)

- [x] AppButton (variant: solid/soft/outline/ghost, color, size, loading, icon)
- [x] IconButton
- [x] StatusBadge (green/red/amber/blue/gray + dot)
- [x] Tag
- [x] Card
- [x] Divider
- [x] PageTitle (제목 + 설명 + 우측 액션 슬롯)
- [x] EmptyState
- [x] AppSpinner (기존 Spinner 대체)
- [x] FormField (label + hint + error 래퍼)
- [x] TextField / SelectField / DateField / AppTextarea
- [x] Toggle / Checkbox
- [x] SearchInput
- [x] Avatar

### 유기체 (app/components/organisms)

- [x] AppSidebar (앱 스위처 + 앱별 네비, shared/nav.ts)
- [x] AppTopbar (사용자·로그아웃)
- [x] DataTable (툴바: 검색·페이지크기·엑셀 + 넘버링·정렬·행액션 + 페이지네이션)
- [x] StatCard (KPI)
- [ ] AppModal / ConfirmDialog
- [ ] RecordForm (재작성)
- [ ] ChatPanel (방 목록 + 대화)
- [ ] MobileBlock ("PC에서 이용해 주세요")

### 템플릿 (app/components/templates)

- [x] AdminShell (Sidebar + Topbar + 본문)
- [ ] ListPage / DetailPage / FormPage / DashboardPage / MobileAttendancePage

## Phase 2 — 셸

- [x] shared/nav.ts (apps → sections → items)
- [x] default.vue → AdminShell 사용
- [x] 1024↓ 사이드바 햄버거

## Phase 3 — 공고추천 재스킨

- [x] `/[table]` 목록 → DataTable
- [ ] 상세/edit/new → 새 폼·상세 컴포넌트
- [x] 대시보드 → StatCard
- [ ] Relations 3종 재스킨

## Phase 4 — 시니어 앱 신규(목데이터)

- [ ] app/mocks/senior/\*.ts
- [ ] /senior 대시보드(오늘 출결)
- [ ] /senior/workers (+[id])
- [ ] /senior/worksites (+[id], /new)
- [ ] /senior/attendance (목록·수정)
- [ ] /senior/notices (+/new)
- [ ] /senior/accounts
- [ ] /senior/chat
- [ ] 모바일: 출퇴근 3화면 + 그 외 MobileBlock

## Phase 5 — 검증

- [ ] npm run dev 전체 동작
- [ ] 타입 체크

## 디자인 대조 (HTML 시안 vs 구현)

- [x] 1차 대조 에이전트 → 불일치 수정(브랜드 blue, Noto600, 사이드바 계정, 테이블 체크박스/상세, 버튼 웨이트, 배지 패딩, 페이지네이션 웨이트)
- [x] 2차 대조 에이전트 → 7건 반영 확인, hover/미세편차 정리 → 정적 화면 시안과 통일

## Phase 4 — 시니어 어드민 실 API 연동 (dbo-admin)

근거: `C:\Works\handoff\openapi-admin.json` (2026-08-25, 26개 엔드포인트)

- [x] `app/types/dbo.ts` — 명세 기반 요청·응답 타입
- [x] `app/composables/useDboAdmin.ts` — Edge Function 클라이언트 + 오류 한국어화
- [x] `app/utils/dbo.ts` — 요일·출결 상태·시각(Asia/Seoul)·전화번호 포맷
- [x] `shared/nav.ts` — 공지 제거(API 미구현), 사업 관리 추가, 라벨 정리
- [x] `/senior` 대시보드 — 오늘 출결 집계 + 확인 필요 근무 + 운영 규모
- [x] `/senior/workers` 명부 목록·검색·상태 필터·등록
- [x] `/senior/workers/[id]` 상세 수정(전화번호 변경 경고)·계약 종료·반복 배정 CRUD
- [x] `/senior/worksites` 근무지 목록·등록·수정 + QR 토큰 열람·재발급
- [x] `/senior/attendance` 기간·근무지·이름 조회 + 대리 기록 수정 + 엑셀 내보내기
- [x] `/senior/programs` 사업 목록·등록·수정(구분 색)
- [x] `/senior/accounts` 운영관리자·수요처 계정 발급·수정·종료
- [x] `/senior/chat` 채팅방 목록·대화 열람·활성/종료
- [x] `npm run build` 통과 + 8개 라우트 HTTP 200 확인
- [ ] 실제 master 세션으로 화면 왕복 검증 (데이터 0행 상태여서 브라우저 확인 필요)

### 백엔드 미구현으로 화면을 만들지 않은 항목

- 어드민 공지 운영(W5/W6): 대상 지정·확인율 집계·회수·미열람 재발송
- 출결 CSV 서버 내보내기(현재는 클라이언트 엑셀로 대체)
- 게시판·댓글·시니어 메모, 인앱 알림함, AI 근거 문서·FAQ·미답변, 리포트·날씨
- 어드민 채팅방 생성(열람·상태 변경만 가능)

## Phase 5 — 구인구직 상세·수정·생성 화면 디자인 통일

목록 화면은 이미 시안 디자인으로 넘어왔는데 상세·수정·생성만 Nuxt UI 날것으로 남아 있었다.
`<script setup>` 은 건드리지 않는다 — 마크업과 클래스만 바꾼다.

- [x] `RecordForm.vue` — 입력 위젯을 프로젝트 atoms 로, 버튼 pill 화
- [x] `[table]/[id]/index.vue` 상세 — 제목·액션 상단바로, 키-값 카드 재구성
- [x] `[table]/[id]/edit.vue` 수정 — 제목 상단바로, AppCard
- [x] `[table]/new.vue` 생성 — 제목 상단바로, AppCard
- [x] `WorkerRelations.vue` — 종사자 상세 하단
- [x] `OrgRelations.vue` — 기관 상세 하단
- [x] `JobRelations.vue` — 공고 상세 하단(요약 타일 + 추천 모달)
- [x] `ResumeSharePanel.vue` — 이력서 공유 패널
- [x] 검증: `<script>` 블록 무변경 확인 + `vue-tsc --noEmit` + `npm test`
- [ ] 브라우저 육안 확인 (로그인 계정이 없어 사용자 확인 필요)
- [x] 고아가 된 구식 `Spinner.vue` 삭제(전부 `AppSpinner` 로 옮겨감)

### 공지 발송 채널·미열람 조회

- [x] `/senior/notices` 목록과 `/senior/notices/[id]` 상세
- [x] 참여자별 문자·푸시 접수 상태 및 실제 열람 기록 표시
- [x] 전체·문자·푸시 필터와 전체·미열람·열람 완료 필터
- [x] 문자와 푸시 병행 수신자는 양쪽 채널에 포함
- [x] 앱 미가입자는 미열람에서 제외하며 기존 공지의 채널은 추정하지 않음
- [ ] 운영 DB 마이그레이션과 dbo·dbo-admin·어드민 배포 및 실데이터 확인

서버의 `20260917000000_dbo_notice_deliveries.sql` 적용이 선행되어야 한다.
문자·푸시 필터는 공급자 접수 기준이며 단말 수신 보장이나 열람 완료를 뜻하지 않는다.
이력 없는 기존 공지는 화면에서 이력 없음으로 안내한다.

## Phase 6 — FAQ 승인 관리 (`/senior/faqs`)

담당자가 앱에서 올린 FAQ(`pending`)를 master 가 웹에서 승인·반려한다. 서버 변경 없음.
조회는 supabase-js 로 RLS 를 타고 직접 읽고, 승인·반려만 dbo-admin `PATCH /faqs/{id}` 로 쓴다.

- [x] `Faq`·`FaqStatus` 타입, `useFaqs`(조회), `updateFaqStatus`(쓰기)
- [x] `utils/faqs.ts` 라벨·톤·필터·범위·오류 메시지 + `test/faqs.test.ts`
- [x] `/senior/faqs` 목록 — 승인 상태 배지, 상태 필터, 질문·답변 검색
- [x] `/senior/faqs/[id]` 상세 — 승인·반려(사유 없음, 결정 번복 허용)
- [x] 좌측 메뉴 '소통' 에 FAQ 관리 추가
- [x] `npm test` + `npm run build`
- [ ] master 세션으로 목록·상세·승인·반려 왕복 브라우저 확인 (사용자 확인 필요)

원격 DB 에 서버의 `20260925000000_dbo_knowledge_manager.sql` 이 적용되어 있어야 한다.

## Phase 7 — 목록 체크박스 제거·본문 최대 폭 해제·상세 2열

체크박스는 디자인 개편(6007301)에서 시안을 옮기며 들어온 장식이다. 선택 기능이 없다.

- [x] `[table]/index.vue` 의 `selectable` 제거 + DataTable 의 `selectable` prop·마크업 제거
- [x] `AdminShell.vue` 본문 `max-w-[1200px]` 제거 (폼 화면은 자체 `max-w-3xl` 유지)
- [x] `[table]/[id]/index.vue` 상세 — `max-w-4xl` 제거, 항목 2열(긴 값은 2칸 병합)
- [x] `npm test` + `npm run build`
- [ ] 브라우저 육안 확인 (사용자 확인 필요)

## Phase 8 — AI(RAG) 문서 관리 (`/senior/documents`)

서버 설계: `dolbomdari-server/docs/superpowers/specs/2026-09-15-dbo-documents-admin-design.md`.
이번 범위는 목록·상세·수정. 신규 등록(파일 추출)은 다음 라운드.

- [x] `DocumentListItem`·`DocumentDetail`·`DocumentState` 타입, `listDocuments`·`getDocument`·`updateDocument`
- [x] `utils/documents.ts` 상태 톤·범위 라벨·용량·`buildDocumentPatch`·`utcYesterday` + `test/documents.test.ts`
- [x] `/senior/documents` 목록 — 상태 배지, 파일명 검색, 서버 페이지·정렬
- [x] `/senior/documents/[id]` 상세 — 버전·발효일·종료일·본문 수정, 색인 청크 수, 근거에서 빼기
- [x] 좌측 메뉴 '소통' 에 AI 문서 관리 추가
- [x] `npm test` + `npm run build`
- [ ] master 세션으로 목록·상세·수정·근거에서 빼기 브라우저 확인 (사용자 확인 필요)

## Phase 9 — AI 문서 등록 (md·docx·pdf)

HWP 는 지원하지 않는다(사용자 결정). 서버는 텍스트만 받으므로 브라우저가 추출한다.

- [x] `pdfjs-dist`·`mammoth` 설치 — 등록 화면에서만 동적 import
- [x] `utils/documentImport.ts` 형식 판별·텍스트 정리·등록 본문 검증 + `test/documentImport.test.ts`
- [x] `useDocumentExtract` — md(텍스트)·docx(mammoth)·pdf(pdf.js) 추출
- [x] `createDocument` API + `/senior/documents/new` 등록 화면(추출 → 검수·수정 → 등록)
- [x] 목록 상단 「문서 등록」 버튼
- [x] `npm test` + `npm run build`
- [ ] 실제 md·docx·pdf 파일로 추출 품질 브라우저 확인 (사용자 확인 필요)

## Phase 10 — 운영 피드백 4건 (2026-10-03)

계획: 담당자(사회복지사) 어드민 로그인 + 담당 수요처 출결만 열람, 배정 수정이 앱에 반영되도록 근무 행 재동기화,
명부 역할 필터, 담당자 상세에 「담당 수요처」 편집. 서버(`dolbomdari-server`)·앱(`db-operation-rn`) 변경 포함.

### 2. 배정 수정 → 앱 반영
- [x] 서버: 배정 생성·수정·삭제 시 오늘(KST) 이후·출결 없는 `dbo_shifts` 재동기화 + 테스트
- [x] 앱: 내정보 탭이 포커스마다 배정을 다시 불러온다

### 3. 명부 역할 필터
- [x] 서버: `GET /directory?role=senior|manager` + 라우트 스키마
- [x] 어드민: 명부 목록에 역할 PillSelect

### 4. 담당자 상세 → 담당 수요처
- [x] 상세: 시니어만 「반복 배정」, 담당자는 「담당 수요처」 카드
- [x] 담당 수요처 저장 경로(서버/어드민 API)

### 1. 담당자 어드민 로그인
- [x] 서버 문지기(dbo-admin) manager 허용 + 출결 범위를 담당 수요처로 제한 + 테스트
- [x] 어드민 Nitro `requireAdmin` manager 롤 + 사이드바는 출퇴근 기록만
- [x] 미들웨어 첫 화면 `/senior/attendance`, 권한 없음 시 로그인 화면 안내 문구

### 검증
- [x] 서버 `deno test` · 어드민 `npm test` + `npm run build` · 앱 타입체크
- [ ] 서버 배포(`make deploy-dbo` 등) — 사용자 확인 후
- [ ] 담당자 계정으로 로그인·출결 목록·수정, 명부에서 담당 수요처 지정 브라우저 확인 (사용자 확인 필요)

## Phase 11 — 배정 담당자 칸 동기화 (2026-10-08)

계획: 앱은 `dbo_assignments.manager_profile_id`(배정 담당자)로, 어드민은 `dbo_worksites.manager_directory_id`(근무지 담당자)로
담당 범위를 정해 서로 어긋났다(김미영 사례). 앱·RLS 는 그대로 두고, 근무지 담당자를 배정 담당자 칸에 맞춰 채운다.

- [ ] 마이그레이션: `dbo_sync_assignment_managers(worksite_ids)` 함수 + 기존 데이터 1회 동기화 — 파일 생성이 권한 정책에 막혀 사용자 결정 대기
- [x] 서버: 배정 생성·담당 수요처 저장·명부 등록·근무지 담당자 변경·담당자 종료/상태 변경 때 동기화 + 테스트 (e80b2c7)
- [x] 서버: 담당자 로그인 때 동기화(실패해도 로그인은 계속)
- [x] 리뷰 반영(재시도해도 같은 결과, managerProfileId 거절, 근무지 생성 시 동기화 제거)
- [x] 어드민: 근무지 담당자 라벨 정정 (8eaf2b4)
- [ ] 배포: 마이그레이션 → 서버(dbo-admin·dbo-public). 서버만 먼저 나가면 저장이 manager_sync_failed
- [ ] 운영 데이터: 햇살요양원 근무지 담당자 칸의 한정숙(role=worksite) 정리 — 사용자 확인 대기

## Phase 12 — 근무지 담당자 칸으로 담당자 범위 일원화 (2026-10-08)

계획: 담당자(사회복지사)는 「근무지 담당자」로 근무지에 1명 지정한다(`dbo_worksites.care_manager_directory_id`, 명부 id).
앱·어드민 모두 「시니어 → 배정 → 근무지 → 근무지 담당자」로 범위를 정한다. Phase 11(배정 담당자 동기화)은 폐기한다.
`manager_directory_id` 는 원래 의미(수요처 담당자, role=worksite)로 되돌린다. 배정의 `manager_profile_id` 는 남기되 읽지 않는다.

- [x] 마이그레이션 `20261008020000_dbo_worksite_care_manager.sql`: 새 칸 + 값 이전 + RLS 함수 5개
- [x] 서버: Phase 11 동기화 커밋(e80b2c7) 되돌리기 (7929223)
- [x] 앱 API + 마이그레이션 (78b4a61), dbo-admin (c24f9b0) — 서버 테스트 334 통과, 리뷰 반영(manageablePeople 페이지 처리)
- [x] 어드민 화면: 근무지 담당자/수요처 담당자 분리 (332a239)
- [x] 시니어 앱: 「담당 선생님」을 서버 담당자 목록에서 근무지 기준으로 (6c64430)
- [ ] 시니어 앱 구 함수 `api/dbo-open-direct` 정리(아직 배정 담당자 기준, package.json deploy:api 에 남아 있음)
- [ ] 데모 시드: 근무지 담당자(care_manager_directory_id) 채우기 — 운영 DB 를 덮을 수 있어 담당자 배치 확정 후
- [ ] 배포: 마이그레이션(db push) → 서버(dbo, dbo-admin) → 어드민 → 앱(OTA)
- [ ] 확인: 김미영 앱·어드민 모두 늘봄어린이집만, 근무지 화면에서 담당자 지정 후 앱 범위 반영

## Phase 13 — 수요처 담당자 상세 + 담당 수요처 지정 (2026-10-09)

계획: 명부 상세가 수요처 담당자(role=worksite)도 다룬다. 담당 수요처는 1곳이고, 지정하면 권한 칸
`dbo_directory.worksite_id` 와 표시 칸 `dbo_worksites.manager_directory_id`(수요처 담당자)를 함께 맞춘다.
근무지 담당자(사회복지사, care_manager_directory_id)와 다르다.

- [x] 서버: 명부 상세·수정·종료에 worksite 역할 포함 + `PUT /directory/{id}/worksite` + 테스트 (서버 340 통과)
- [x] 어드민: 명부 목록 수요처 행 → 상세, 상세에 「담당 수요처」 카드·지정 모달(1곳)
- [x] 리뷰 반영: 이메일 계정 저장 시 빈 전화번호 전송으로 400 나던 문제
- [ ] 배포: 서버(dbo-admin) → 어드민

## Phase 14 — 목록 화면 엑셀 내보내기 (2026-10-11)

계획: 내보내기가 없던 senior 목록 화면에 상단바 「엑셀 다운로드」를 붙인다. 페이지가 있는 목록은 조회 조건 전체를
`fetchAllPages` 로 받아 내보내고, 전량을 이미 받은 목록(FAQ·사업·계정)은 화면의 행(필터 반영)을 그대로 쓴다.
셀 값은 화면 표기(라벨·이름)로 바꾸되 날짜는 연도까지 쓴다.

- [x] `excel.ts`: 연도 포함 시각 표기 `excelStamp` + 테스트
- [x] 명부 관리 (`/senior/workers`)
- [x] 근무지·수요처 (`/senior/worksites`)
- [x] 계정·권한 (`/senior/accounts`)
- [x] 사업 관리 (`/senior/programs`)
- [x] AI 문서 관리 (`/senior/documents`)
- [x] FAQ 관리 (`/senior/faqs`)
- [x] 공지 목록 (`/senior/notices`)
- [x] 공지 수신자 (`/senior/notices/[id]`)
- [x] 테스트·타입검사(신규 오류 0) → 리뷰(지적 없음, 근무지 빈 값 표기만 맞춤)
- [x] 내보내기 중 화면 전체 스피너 오버레이(`useExcelExport` + `ExcelExportOverlay`) — 내보내기 있는 10개 화면 공통

## Phase 15 — 시니어 월간 리포트 (2026-10-14)

계획: master 전용 `/senior/reports` — dbo-admin `GET /dbo-admin/reports/monthly`(서버 브랜치 `feat/admin-monthly-report`)로
출결·인력·공지를 월 단위로 본다. 서버는 원값만 주고 비율·표기는 어드민 `utils/reports.ts` 가 만든다.

- [x] 타입(`MonthlyReport`)·API 클라이언트(`getMonthlyReport`)·표기 유틸(`recentMonths`·`pct`·`fmtMinutes`·`throughLabel`) + 테스트
- [x] 메뉴 「리포트」(master 만) + 미들웨어로 master 외 홈 이동 + 테스트
- [x] 리포트 페이지 — 요약·상태 분포·일별 추이·근무지/사업별·결석 상위·인력·공지
- [x] 테스트·타입검사(신규 오류 0)
- [ ] 서버 배포 후 실제 master 세션으로 화면 확인(메뉴·월 전환·빈 달 문구), worksite 계정 직접 입력 시 홈 이동

## Phase 16 — 대시보드·리포트 캐시 (2026-10-14)

계획: 메뉴를 오갈 때마다 집계 API 를 다시 부르지 않게 탭 메모리 TTL 캐시(5분)를 둔다. 5분 안에는 요청 없이 캐시를 보이고,
상단바 「새로고침」으로 강제 갱신한다. 화면에 「HH:MM 기준」을 적어 캐시된 값임을 알린다. 서버 변경 없음.

- [x] `utils/ttlCache.ts` — TTL·강제 갱신·실패 미보관·동시 호출 합치기·비우기 + 테스트
- [x] 로그아웃·권한 거부 시 캐시 비우기(`useAdminRole().clear()`)
- [x] 시니어 대시보드(`/senior`) — 오늘 출결·규모 카드
- [x] 구인구직 대시보드(`/`) — 핵심 지표·테이블 건수
- [x] 리포트(`/senior/reports`) — 월별
- [x] 테스트·타입검사(신규 0) → 리뷰(계정 전환 시 캐시 잔존·첫 로딩 중 새로고침 경쟁 2건 반영)

## Phase 17 — 구인구직 상세 공통 컴포넌트 + 기관 화면 (2026-10-14)

계획: 종사자 상세에 페이지 분기로 넣었던 머리·숨김·카드 묶음·시각 표기를 레지스트리 `TableDef.detail` + 공통 `RecordDetail` 로 옮기고,
기관 담당자·기관 상세에 같은 방식을 적용한다. 하단 기록 표는 `RelationTable` 로 공통화하고 난수 id 를 이름으로 바꾼다.
기관 목록에 등록 공고·관심 종사자·연락한 종사자 수 컬럼을 붙인다(서버 `counts`).

- [x] `recordDetail.ts` 순수 함수 + `RecordDetail.vue` + 상세 페이지 교체(종사자 회귀 없음) + 테스트
- [x] 서버 `resolveRefs` 추출·단건 조회 적용, 기관 담당자·기관 `detail`
- [x] 기관 목록 집계 컬럼(`tallyCounts` 테스트, `attachCounts`, 정렬 가드)
- [x] `RelationTable` 공통화, 기관 하단 표 이름·서울 시각
- [x] 테스트·타입검사(신규 0) → 리뷰(담당자 엑셀 「소속 기관」 머리글 중복 반영) → 화면 확인 요청

## Phase 18 — 어드민 점검 개선 (2026-10-16)

계획: 점검에서 나온 항목을 `improvements.md` 에 우선순위로 모으고 위에서부터 처리한다. 항목별 체크는 그 파일에서 한다.

- [x] 개선 목록 문서(`improvements.md`)
- [ ] 1순위 보안 → 2순위 데이터 정확성 → 3순위 표기 → 4순위 접근성 순서로 처리

## 이력서 PDF 글자 누락 수정 (2026-10-28)

- [x] 샘플 PDF 내장 글꼴 디코드 — 서브셋 109개 글리프 중 33개 손상 확인(원본 TTF 는 정상)
- [x] 내장 글꼴 글리프 전수 디코드 테스트 추가(실패 확인) → `subset: false` 로 통과
- [x] 재생성 샘플 육안 확인(성명·날짜·서명란 전부 표시), vitest 278 · vue-tsc 통과
- [x] 리뷰 반영 — 테스트의 `lookup(..., PDFRawStream)` 타입 오류(TS2769)를 `instanceof` 필터로 수정. `test/` 는 vue-tsc 범위 밖이라 strict `tsc` 로 따로 확인
- [x] ~~배포 후 실제 이력서 PDF 다운로드 확인~~ — 같은 날 서버 PDF 렌더러를 지워 해당 없음(아래 A4 작업)

## 이력서 서류 A4·워터마크·저장 + 상세 화면 정리 (2026-10-28)

계획: 어드민 이력서 상세와 링크 공개 열람(`/r/[token]`)의 서류를 A4 장(794×1123px)으로 나눠 보이고, 장마다 가운데에 돌봄다리 마크
워터마크(폭 18%·투명도 12%)를 얹는다. 넘치면 줄 단위로 다음 장에 넘기고 머리글은 다시 쓰지 않는다. 장을 브라우저에서 그림으로 떠서
PDF·PNG(여러 장은 세로로 이어 붙인 한 장)로 저장한다. 공개 링크는 종사자당 하나만 살려 두고, 복사는 주소만 한다.
상세 카드의 JSON 칸(경력·자격·훈련·학력·비상연락처·동의·서명)은 항목별 줄로 풀고, 칸 이름은 굵게 한다.

- [x] 링크 복사 시 주소만 복사(비밀번호 제외)
- [x] 공개 링크 발급 시 이전 링크 자동 폐기(서버) + 살아 있는 링크가 있으면 발급 전 확인창
- [x] 상세 카드 JSON 칸 항목별 표기(`resumeFields.ts` + `buildDetailView` 문구 함수) + 테스트
- [x] 상세 카드 칸 이름 굵게(`RecordDetail` 공용 — 모든 테이블)
- [x] 장 나누기 순수 함수(`resumePages.ts`) + 테스트
- [x] 저장(`resumeExport.ts` — html-to-image → PNG 이어 붙이기 / pdf-lib PDF)
- [x] `ResumeDocument` A4 장·워터마크·축소 표시, 상세 화면 서류 카드에 저장 버튼, 공유 패널 PDF 버튼 제거
- [x] 서버 PDF 렌더러·글꼴·라우트·테스트 제거(쓰는 곳이 없어짐), `@pdf-lib/fontkit` 제거 — `pdf-lib` 는 브라우저 저장에 계속 쓴다
- [x] 링크 레포에 같은 서류 컴포넌트·유틸·테스트 복제 + 열람 페이지 저장 버튼
- [x] 테스트·타입검사·빌드(두 레포) — 어드민 vitest 289·타입 오류 기존 21건 그대로·빌드, 링크 vitest 17·빌드
- [x] 브라우저 실측 확인 — 한 장·여러 장 장 나누기, 저장 파일 열어 보기(링크 페이지에 API 응답을 가짜로 넣어 확인)
  경력 1건 1장 · 긴 글 섞인 40건 3장 · 모바일 390px 24건 2장 모두 표 높이 ≤ 1011px, PDF 쪽수 = 화면 장 수, PNG 육안 확인
- [x] 리뷰 에이전트 — 코드 리뷰(커밋본 버그 없음, 복제본 동기화 지적 반영), 에러 처리 리뷰 9건 중 8건 반영(아래 결정 기록)
- [ ] 배포 후 어드민 상세 화면·실제 링크로 확인 — 특히 아이폰 사파리·카카오톡 인앱에서 PDF·이미지 받기

## 사업자등록증 관리자 등록 + 기관 상세 표시 (2026-10-29)

계획: 서류 올리기 화면이 없던 시절에 가입한 기관은 사업자등록증이 없다. 담당자에게 따로 받은 파일을 관리자가 기관 상세에서 대신 올린다.
기관 상세 「기관 정보」 카드에 `사업자 등록증  등록 됨 (보기)` 행을 넣는다 — 바로 보이지 않고 (보기)를 누르면 새 창에서 연다.
서류는 지금처럼 담당자 행(`organization_manager.document_path`)에 둔다. server 레포·DB·앱은 바꾸지 않는다. 이미지(JPG·PNG·WEBP)만 받는다.

- [x] 허용 형식·크기 공용 규칙(`shared/orgDocument.ts`) + 테스트
- [x] 서명 업로드 주소 발급 `POST /api/admin/org-documents/[id]/upload-url` (master 전용)
- [x] 업로드한 파일을 담당자에 연결 `POST /api/admin/org-documents/[id]/attach` — `document_path` 만 바꾸고 승인 상태는 그대로
- [x] `useAdminApi.uploadOrgDocument` — 주소 발급 → 브라우저가 Storage 로 바로 업로드 → 연결
- [x] `OrgDocumentRow` — 등록 됨 (보기) / 미등록 + 등록·교체 버튼, 「기관 정보」 카드에 한 줄
- [x] 테스트·타입검사 — vitest 292, 새 타입 오류 없음(기존 21건 그대로)
- [x] 리뷰 에이전트 — 확신도 높은 문제 없음, 참고 3건 중 2건 반영(연결 경로 모양 검사, 교체 확인을 파일 고른 뒤로)
- [ ] 배포 후 실제 기관에서 등록 → (보기) → 담당자 상세 「제출 서류」에도 같은 그림 · 승인 상태 그대로인지 확인

## 담당자 메뉴에 명부 관리·근무지·수요처 열기 — 맡은 근무지만 (2026-11-11)

계획: 담당자(manager) 어드민 메뉴에 「명부 관리」·「근무지·수요처」를 연다. 둘 다 맡은 근무지(`care_manager_directory_id` = 본인)만 보고 읽기만 한다.
명부는 `dbo-admin` 명부 API 가 master 전용이라 공지·채팅처럼 담당자 전용 화면(`ManagerWorkerList`)을 두고 앱 RLS(`dbo_can_read_directory`)로 읽는다.
근무지는 서버 `GET /worksites` 가 이미 담당자에게 열려 있고 맡은 근무지로 좁히므로 메뉴만 연다. 서버는 바꾸지 않는다.
공지·채팅은 develop `9022134` 에 이미 있다(배포 전) — 범위는 지금대로(본인이 보낸 공지 · 본인이 든 방, 결정 D35) 둔다(사용자 결정).

- [x] `shared/nav.ts` — 담당자에게 `/senior/workers`·`/senior/worksites` 그 주소만 열기(상세는 막음) + `test/nav.test.ts`
- [x] `app/utils/managerWorkers.ts` — 줄 만들기(지금 유효한 배정의 근무지)·거르기 순수 함수 + 테스트
- [x] `ManagerWorkerList` — 이름·연락처·근무지·상태, 이름/전화 검색·근무지·상태 필터, 이름 누르면 `MemberNotesModal`
- [x] 명부 화면이 담당자면 `ManagerWorkerList` 를 그리고 master 조회는 부르지 않기
- [x] 근무지 화면 — 담당자·수요처는 사업 이름을 RLS 로 읽어 사업 칸이 id 대신 이름이 되게
- [x] 테스트·타입검사·빌드 — vitest 658, 타입 오류 기존 21건 그대로(새 오류 0), 빌드 성공
- [x] 리뷰 에이전트 — 확신도 높은 문제 없음, 참고 3건 중 오래된 주석 1건 반영(나머지는 아래 결정 기록)
- [ ] 배포 후 담당자 계정으로 두 메뉴 확인(맡은 근무지만, 상세 주소는 막힘)

## 담당자 FAQ 등록·AI 문서를 앱과 같은 기능으로 (2026-11-11)

계획: 담당자 어드민의 FAQ 등록·AI 문서를 앱 「FAQ · 답변 자료」(db-operation-rn `app/faq/*`)와 같은 기능으로 맞춘다. 서버는 앱 API(`/dbo`)가
이미 다 받으므로 바꾸지 않는다. 문서 형식(txt·xlsx)은 올리기 화면이 하나라 master 에게도 같이 열린다.

- [x] FAQ 등록 — 비슷한 질문(AI 인식용, 10개·200자), 적용 범위 「기관 전체 / 근무지 하나」(기본 기관 전체), 근무지 조회 실패 시 안내·다시 시도, 저장됐는지 모를 때 다시 누르지 않게
- [x] AI 문서 목록 — 앱과 같은 상태(제외함·준비 중·미정·발효예정·만료·사용 중), 적용 범위·크기·인용 칸, 제외한 문서는 아래로
- [x] AI 문서 — 「제외」(확인 창)·「다시 사용」(`PATCH /dbo/documents/{id}`)
- [x] 문서 올리기(담당자) — 적용 범위 「기관 전체 / 근무지 하나」, 버전·발효일·종료일 칸 숨김(앱 API 가 안 받음), 파일명 200자, 같은 이름(409)·저장 모름 안내
- [x] 문서 형식 txt·xlsx 추가 — 엑셀은 앱 `sheetsToText`·`cellToText` 와 같은 규칙(시트 이름 머리, 칸은 탭, 날짜·시각은 시간대 없이)
- [x] 순수 함수 테스트 · 전체 테스트·타입검사·빌드 — vitest 687, 타입 오류 기존 21건 그대로, 빌드 성공, 실제 SheetJS 파일로 추출 확인
- [x] 리뷰 에이전트 — 코드 리뷰 4건·오류 처리 15건 중 반영(아래 결정 기록), 반영분 재리뷰
- [ ] SheetJS 0.18.5 읽기 취약점(CVE-2023-30533·CVE-2024-22363) — 0.20.x(CDN 판) 교체 여부 사용자 결정 대기
- [ ] 배포 후 담당자 계정으로 FAQ 등록(비슷한 질문·기관 전체)·문서 제외/다시 사용·엑셀 올리기 확인

## 근무표·담당자 공지·채팅 화면 색 깨짐 수정 (2026-11-11)

- [x] 원인 — `9031152`·`9022134` 가 테마에 없는 색 토큰(`border-line`·`bg-surface`·`bg-surface-muted`)을 써서 빌드 CSS 에 클래스가 없음(확인)
- [x] 회귀 테스트 `test/themeTokens.test.ts` — 템플릿 색 클래스가 main.css @theme·기본 팔레트·Nuxt UI 색만 쓰는지
- [x] 토큰 교체 — `border-hairline`·`bg-white`·`bg-surface-soft`(정상 화면 `DataTable`·운영관리자 채팅과 같은 값)
- [x] 테스트 690 · 타입 오류 기존 21건 그대로 · 빌드 · 빌드 CSS 에 새 클래스 생성 확인
- [ ] 배포 후 근무표(가로 스크롤 시 이름 열)·담당자 채팅·공지 상세 육안 확인

## HR 어드민 — 근무일 변경·출결 대조·급여·승인·지급·설정 (2026-12-05)

계획: 서버 HR(2026-11-21)의 담당자·승인자·회계 처리 API(`/dbo/hr/*`)를 쓰는 화면이 없어 시니어 휴가 신청이 승인되지 않고 급여가
나오지 않는다. 화면 넷을 만든다 — 「HR 근무지」(담당: 근무일 변경·출결 대조·급여 탭) · 「급여 승인」 · 「지급·명세서」 · 「HR 설정」(master).
설정 API 는 서버 `feat/hr-admin-setup` 의 `dbo-admin /hr/*`(미배포), 나머지는 배포된 앱 함수 `/dbo/hr/*` 를 쓴다. 결정은 context-notes 「HR 어드민」.

- [x] 타입(`types/hr.ts`) · 호출(`useHrApi` · `useDboAdmin` 설정 호출) · 오류 문구·표기 유틸 + 테스트
- [x] 메뉴·라우트 가드 — HR 묶음, 담당자·수요처는 「HR 근무지」만, 담당 권한 없으면 숨김 + nav 테스트
- [x] HR 설정 화면 — 기관·HR 근무지·권한(막힌 권한·근무지 경고 포함)
- [x] HR 근무지 — 근무일 변경 탭(승인·보완 안내·취소·출근 중단 기록)
- [x] HR 근무지 — 출결 대조 탭(한 건·여러 건) + 기본값·낡음 판정 테스트
- [x] HR 근무지 — 급여 탭(차수 열기·사람별 검토·빼기·제출·버리기·정정 차수) + 금액 미리 계산 테스트
- [x] 급여 승인 화면(승인·반려)
- [x] 지급·명세서 화면(지급 확인·명세서 PDF 올리기·게시·보기)
- [x] 전체 테스트·타입 검사·빌드 — vitest 731, 타입 오류 기존 18건 그대로(HR 0), 빌드 성공
- [x] 리뷰 에이전트 — 코드 리뷰 2건·근처 2건, 오류 처리 9건 중 클라이언트로 고칠 수 있는 것 반영(context-notes 「리뷰 뒤」), 서버 몫 4건은 요청으로 남김
- [x] 브라우저 테스트(2026-12-06) — Aside 브라우저 + 가짜 Supabase(메모리, 운영 DB 무접촉)로 네 화면의 처리 흐름과 담당자·수요처 메뉴 노출 확인, 찾은 3건 수정(context-notes 「브라우저 테스트」). vitest 733 · 타입 오류 기존 18건 그대로
- [x] 스크린샷 확인(2026-12-06) — 네 화면·창 20장, 빈 선택 칸·금액 열 붙음·출근 중단 표시 3건 수정. vitest 733 · 타입 오류 기존 18건 그대로
- [ ] 배포 후(서버 설정 API 먼저) 시범 기관으로 설정 → 휴가 승인 → 대조 → 급여 → 승인 → 지급 → 명세서 한 바퀴 확인

## HR 기획서 정렬 (2026-12-06)

서버는 `feat/hr-plan-align`(사람별 확정 구조)으로 끝났다. 어드민을 그 계약에 맞춘다. 결정은 context-notes 「HR 기획서 정렬」.

- [x] Task 7 — 타입·API·순수 함수(`hrPay` 신설, 상태 15개·권한 2개), 옛 급여 승인·지급·급여 탭 화면과 메뉴 삭제. vitest 733, 빌드 성공
- [x] Task 8 — HR 근무지 「출결 확인」 탭·출결 검토 창·누락 근무일 추가 창, 근무지 고르기에 급여 관리자 기관 근무지 포함. vitest 733, 빌드 성공, 타입 오류 16건(기준과 같음)
- [x] Task 9 — 현장별 월 시급 화면(`/senior/hr/rates`, 급여 관리자 전용). vitest 733, 빌드 성공, 타입 오류 16건(기준과 같음)
- [x] Task 10 — 개인별 월 급여 목록(`/senior/hr/payroll`)과 개인 급여 상세(`/senior/hr/payroll/person`), 지급·공제(`HrPayItems`)·확정(`HrConfirmPanel`) 컴포넌트, `parseAmountWon` 등 순수 함수. vitest 739, 빌드 성공, 타입 오류 16건(기준과 같음)
- [x] Task 11 — 메뉴(HR 근무지·현장별 월 시급·개인별 월 급여·HR 설정)·라우트 가드·사이드바 표시 규칙(`hrMenuVisible`), HR 설정 안내 문구, HR 근무지 화면이 `useHrManagerSites` 를 쓰게 정리. 옛 화면·컴포넌트 잔재 없음 확인. 리뷰는 컨트롤러 몫
- [x] 최종 전체 리뷰 수정 — 확정한 달의 명세서 교체 폼, 출결 검토 기본값의 결근 미리 고름 제거, 급여 목록 기본 달(지난달), 실수령액 음수 막기, 금액 칸 휠 변경 막기. 결정은 context-notes 「최종 전체 리뷰 수정」

## HR 기획서 정렬 — 브라우저 테스트 (2026-12-06)

기획서 정렬 뒤 화면은 자동 테스트로만 확인했다. 가짜 Supabase(서버 `feat/hr-plan-align` 코드를 기준으로 새 API를 흉내, 운영 DB 무접촉)와 Aside 브라우저로 눌러 본다. 결정은 context-notes 「HR 기획서 정렬 — 브라우저 테스트」.

- [x] 가짜 서버를 새 API로 고치고, 고치면서 찾은 어드민↔서버 계약 차이 정리(7건, context-notes)
- [x] HR 근무지 — 출결 확인 탭·확인 필요 배지·출결 검토 창·누락 근무일 추가
- [x] 현장별 월 시급 — 저장·사유 필수·응답 유실(16진수 입력이 저장되는 문제 발견)
- [x] 개인별 월 급여 목록 — 기본 달(지난달)·상태별 표시·지급 예상액 열
- [x] 개인 급여 상세 — 지급공제 넣기(응답 유실)·빼기·없음 확인·확정과 명세서 올리기·명세서 열기·확정 후 변경·명세서 교체(R23)
- [x] 근무지 담당(operator)·운영관리자 메뉴와 금액 노출
- [x] 찾은 문제 수정(금액 칸 쉼표·16진수, 출결 검토 창 시각 칸, 오류 문구 4건·옛 용어 「대조」 2곳) — 서버 `access`·오류 이름은 서버 저장소에서. vitest 756, 빌드 성공, 타입 오류 16건(기준과 같음), 같은 화면 다시 확인

## HR 화면을 기획서 위치로 옮기기 (2026-12-06 밤)

사용자 지적(「메뉴 이름이 왜 HR 근무지야?」 → 「기획서 대로 하라고」). 새 메뉴를 없애고 기획서가 말한 기존 화면 안으로 넣는다. 결정은 context-notes 「HR 화면을 기획서 위치로 옮기기」.

- [x] `HrWorksiteMonth` 컴포넌트 — `hr/worksite.vue` 의 현장·달 고르기와 한 패널(근무일 변경 또는 출결 확인)을 떼어 낸다. 주소는 쓰는 화면이 `useListQuery` 로 쥔다
- [x] 출결 확인 → 「출퇴근 기록」의 「출결 확인」 탭(기획서 「기존 출결 메뉴에서 현장·날짜 선택」)
- [x] 근무일 변경 → 「근무표」의 「근무일 변경」 탭(사용자 선택)
- [x] 현장별 월 시급 → 「근무지·수요처」 목록의 [월 시급] 영역(기획서 「기존 현장 관리에서 현장을 선택한 뒤 월 시급 영역으로 진입」). `HrRatePanel` 컴포넌트
- [x] `hr/worksite.vue`·`hr/rates.vue` 와 메뉴·가드 삭제, 메뉴 묶음 이름을 「급여」로(기획서 「급여 메뉴」)
- [x] 개인별 월 급여 목록·상세의 이동 링크(출결 확인·근무일 변경·시급 설정)를 새 위치로, 링크 만드는 함수 테스트
- [x] vitest 761 · `nuxt prepare` + vue-tsc(`-p .nuxt/tsconfig.app.json`) 16건(기준과 같음) · build 성공
- [x] 브라우저 확인 — 운영 연결 3100(메뉴·탭·빈 상태)과 가짜 Supabase 3200(급여 관리자 [월 시급] 창 저장·달 바꾸기·닫기, 개인별 월 급여의 세 링크, 수요처 탭, 휴대폰 폭에서 출결 확인 탭 숨김)
- [x] 리뷰 에이전트(code-reviewer) — 1건(휴대폰 폭 규칙) 반영, 참고 2건 중 월 시급 창 저장 중 닫기 막음. 커밋
- [x] develop·main push (2026-12-07 01:53, `e29e88a`) — Vercel Production 배포는 성공
- [x] **실제 운영 주소 `admin.carebridges.kr` 은 Netlify 라 이 push 로 바뀌지 않는다.** Vercel 은 Supabase env 가 없어 500. 배포 경로를 사용자와 정한다 → 2026-12-07 15:4x 사이트 주인 계정으로 Netlify CLI 로그인 후 `f0b300d` 를 운영 배포(아래 노트)
- [x] develop·main push (2026-12-07 02:49, `f0b300d` 월 시급 상세 이동) — Vercel 빌드 성공. 그러나 Vercel 은 `supabaseUrl` 이 비어 로그인이 안 되고, `admin.carebridges.kr`(Netlify)은 그대로다

## 월 시급을 근무지 상세로 옮기기 · HR 설정 시급 칸 (2026-12-07)

사용자 요청: 「근무지 상세에도 급여 나오도록 하고 급여 수정을 리스트가 아닌 상세에서」, 「HR 설정의 근무지 리스트에 시급 컬럼과 상세 버튼」.
결정(사용자): 담당자인 급여 관리자에게도 상세를 연다(기획서 145쪽 「지정 급여 관리자가 기존 현장 관리에서 현장을 선택해 월 시급 영역으로 진입」).

- [x] 담당자 라우트 가드 — `/senior/worksites/<id>` 한 단계만 연다 (verify: `nav.test.ts`)
- [x] `hrRateLink` → 근무지 상세(`?rateMonth=`), 미설정 안내 문구 (verify: `hr.test.ts`)
- [x] 상세 월 시급 영역 판정 `worksiteRateArea` — 권한·현장 못 읽음(`failed`) 포함 (verify: `hr.test.ts`)
- [x] HR 설정 시급 칸 판정 `setupRateCell` (verify: `hr-setup.test.ts`)
- [x] 근무지 상세 — 월 시급 카드(급여월·기본 시급·사유·이력), 담당자는 급여 관리자 근무지만·기본 정보와 월 시급만
- [x] 근무지 목록 — [월 시급] 버튼·창 제거, 담당자에게도 급여 관리자 근무지의 [상세]
- [x] HR 설정 — 「이번 달 시급」 칸, [상세] 버튼
- [x] vitest 772 · vue-tsc(기준 16) · 3100 브라우저 확인(master) · 가짜 Supabase 3200(담당자 · master 까닭 줄 · 권한 조회 실패 · 저장 중 이탈)
- [x] 리뷰 에이전트(code-reviewer) — 권한 조회 실패를 권한 없음으로 본 것, 저장 중 이탈 막기가 사라진 것 반영
- [x] 커밋

## 한 근무지에 수요처 담당자 여러 명 (2026-12-07, QA 438행)

브랜치: `fix/worksite-contacts`(main f0b300d 위). 서버 짝: dolbomdari-server `fix/worksite-contacts` — 목록 응답 `contacts`.
설계: 서버 `docs/superpowers/specs/2026-12-07-worksite-contacts-design.md`(사용자 선택 1 — 명부 기준으로 보여 주기)

- [x] `worksiteContactNames`(서버 `contacts` → 없으면 옛 `manager` 한 명) (verify: `worksite-staff.test.ts`)
- [x] 「수요처 담당자 미지정」 필터를 `contacts` 기준으로 (verify: `worksiteList.test.ts`)
- [x] 근무지 목록 칸·엑셀, 등록·수정 창의 선택 칸 → 읽기 전용 이름·「명부 상세의 담당 수요처」 안내, 저장 요청에서 `managerDirectoryId` 뺌
- [x] 근무지 상세 이름 전원
- [x] 명부 상세 「표시가 이 사람으로 바뀝니다」 확인 창 제거
- [x] vitest 776 · `nuxt build` · 가짜 Supabase + 빌드본 3200(목록·수정 창·등록 창·상세·미지정 필터)
- [x] 리뷰 에이전트(code-reviewer) — 중요 결함 없음
- [x] 커밋
- [ ] 배포(서버 dbo-admin 먼저, 다음 어드민 Netlify)는 사용자 확인 뒤

## 어드민 계정 발급을 전화번호로 (2026-12-11)

브랜치: `fix/admin-account-phone`(main ab833b5 위). 서버 짝: dolbomdari-server `fix/admin-account-phone` — `POST /accounts` 가 `phone` 을 받는다.
결정 노트: 서버 `docs/superpowers/context-notes-2026-12-11-admin-account-phone.md`

- [x] 발급 창 — 이메일·비밀번호 → 전화번호(이름·전화번호·권한·담당 근무지)
- [x] 목록 칸·엑셀·수정 창의 「이메일」 → 「전화번호」(번호가 없으면 이메일)
- [x] vitest 776 · `nuxt build` · vue-tsc(기준 16 그대로)
- [x] 리뷰 에이전트(code-reviewer) — 중요 결함 없음(참고는 서버 결정 노트)
- [ ] 커밋
- [ ] 배포(서버 dbo-admin 먼저, 다음 어드민) — 사용자 확인 뒤
