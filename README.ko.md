# Pulsar

**Cloudflare Workers**, **Durable Objects(SQLite)**, **외부 의존성이 없는 Go 수집기(`v1.2.2`)** 기반의 올인원 서버 모니터링 및 공개 상태 페이지입니다. 전환 가능한 5가지 ASCII 및 수묵화 테마, Cloudflare Access SSO 관리자 페이지, 자동 저장되는 중앙 집중식 다중 지역 TCP 지연 프로브, GPG 서명된 Debian/Ubuntu APT 저장소, 선택적 BandwagonHost(KiwiVM) 트래픽 동기화를 지원합니다.

> 프론트엔드 테마 시각 요소와 일부 기본 컴포넌트는 MIT 라이선스의 업스트림 프로젝트를 기반으로 하며([THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 참조), Worker 백엔드·Durable Object 저장소·Go 에이전트·관리자 대시보드는 본 저장소의 독립 구현입니다.

[English](README.md) | [简体中文](README.zh-CN.md) | [繁體中文](README.zh-TW.md) | [日本語](README.ja.md) | **한국어**

[![Deploy to Cloudflare](https://deploy.workers.cloudflare.com/button)](https://deploy.workers.cloudflare.com/?url=https://github.com/murelux/pulsar)

---

## 주요 기능

- **5가지 테마 전환**: 유령(기본), 비단잉어(수면 클릭 먹이 주기), 묵죽, 홍매, 창송(우측 클러스터 지표 링·회선 상태·고부하 목록 포함) 및 배경 숨김 옵션.
- **이중 모드 수집**:
  - **푸시 모드(기본)**: `/admin`에서 노드를 추가한 뒤 서버에서 짧은 명령 한 줄을 실행하고 숨김 프롬프트에 토큰을 입력해 HTTPS로 전송합니다(기본 **15초**). 인바운드 포트나 Tunnel이 필요 없습니다.
  - **VPC 풀 모드(선택)**: 개인 Wrangler 설정에 `NODE_*` Workers VPC Service 바인딩을 추가하면 Worker가 자동으로 탐색해 Cloudflare Tunnel로 수집합니다.
- **경량 고정밀 Go 수집기(`v1.2.2`)**: 외부 의존성 및 Python 불필요. **Docker 우선**(`FROM scratch`, 읽기 전용 rootfs, `cap-drop ALL`, 메모리 32 MB 제한, 비루트 `65534:65534`), **강화된 systemd 폴백**, **서명된 Debian/Ubuntu APT 저장소** 지원.
  - TCP 핸드셰이크 전용 측정: 타이머 외부에서 IPv4 사전 해석 및 5분 캐시, `close()` 전 타이머 종료, 3회 측정 중앙값, 동시성 4 제한.
  - 새 측정 라운드가 완료된 경우에만 지연 배열을 포함해 전송량과 요청 수를 절감.
- **자동 저장 중앙 관리자(`/admin`)**: 구성 순서는 **전역 설정 → 서버 → 프로브 지역**. 전역 설정과 프로브 지역은 변경 후 500 ms 뒤 자동 저장됩니다. 최대 **24개 지역 / 48개 TCP 대상**, 보고 간격(기본 **15초**), 프로브 간격(기본 **60초**)을 일괄 배포하며 `v1.2.0+` 에이전트는 재시작 없이 메모리에서 핫리로드합니다.
- **다중 통화 및 KiwiVM 동기화**: 기본 통화와 비교 통화에 `CNY / USD / GBP / EUR / JPY`를 자유롭게 조합(브라우저에서 3개 공개 환율 소스 일일 조회, 비활성화 가능). BandwagonHost KiwiVM API를 통한 실제 청구 트래픽 및 배율 동기화 지원.
- **지연 시각화**: 홈 카드에 `지역 + 프로토콜` 지연 스트립을 낮은 ms 순으로 표시하고, 상세 페이지에 통신사 단일 선택, 지역명 전용 범례, 피크 완화 체크박스, 5열 `ms` 정렬 그리드를 제공합니다.

---

## 빠른 배포 (Cloudflare Workers)

`wrangler.jsonc`는 `keep_vars: true`로 설정되어 있으며 개인 도메인, Tunnel ID, 비밀 키를 포함하지 않습니다.

위 **Deploy to Cloudflare** 버튼을 클릭하거나(저장소를 공개로 유지) Fork 후 **Cloudflare Workers Builds**에 연결하세요:

| 항목 | 값 | 설명 |
| --- | --- | --- |
| Build command | `bun run build` | 타입 검사 및 프론트엔드/Worker 번들링 (Bun 필요) |
| Deploy command | `npx wrangler deploy` | Cloudflare에 배포 (로컬에서는 `bunx wrangler deploy` 가능) |
| Root directory | `/` | 저장소 루트에서 실행 |

1. Worker `Settings -> Domains & Routes`에서 사용자 지정 도메인을 연결합니다.
2. **Cloudflare Zero Trust -> Access -> Applications**에서 `/admin`과 `/api/admin`을 보호하는 Self-hosted 앱을 만든 뒤 Worker `Settings -> Variables and Secrets`에 아래 변수를 추가합니다:

| 변수 | 설명 |
| --- | --- |
| `ACCESS_TEAM_DOMAIN` | 팀 도메인 (예: `https://your-team.cloudflareaccess.com`) |
| `ACCESS_AUD` | 생성한 Access 앱의 Application Audience (AUD) 태그 |

3. `https://your-domain/admin`에 로그인하여 노드를 추가하면 설치 명령과 일회성 토큰을 확인할 수 있습니다.

---

## 수집기 설치, 업그레이드 및 제거

### 방법 1: 한 줄 스크립트 (권장, Docker 우선 / systemd 폴백)

Worker가 현재 도메인을 동적으로 주입하며 `linux/amd64` 또는 `linux/arm64`를 자동 감지하고 SHA-256을 검증합니다. **설치와 업그레이드는 동일한 명령입니다**:

```bash
curl -fsSL https://status.example.com/install.sh | sudo sh
```

- **최초 설치**: `Enter node token (leave empty for pull mode):` 프롬프트가 나타나면 `/admin`의 **토큰 복사**로 얻은 값을 붙여넣고 Enter를 누릅니다(`/dev/tty` 숨김 입력으로 셸 기록과 `ps`에 남지 않음). 비워 두고 Enter를 누르면 풀 모드로 설치됩니다.
- **제자리 업그레이드**: `/etc/pulsar-agent/agent.env`가 있으면 기존 토큰과 설정을 유지한 채 업그레이드합니다(`-s -- --upgrade` 명시 가능).
- **설정 변경 시 재실행 불필요**: `v1.2.2` 이상에서는 `/admin`에서 변경한 프로브 지역·대상·보고 간격·프로브 간격이 자동으로 핫리로드됩니다.

주요 옵션:

| 옵션 | 설명 |
| --- | --- |
| `--upgrade` | 기존 토큰과 설정을 유지하며 명시적 업그레이드 |
| `--token-stdin` | 비대화형 자동화를 위해 표준 입력에서 토큰 수신 |
| `--interval 15` | 초기 보고 간격(초, 기본 15, 배포 후 서버 설정 우선) |
| `--mode systemd` | systemd 서비스 모드 강제 사용 |
| `--url https://status.example.com` | 패널 도메인 수동 지정 |
| `--uninstall` | 컨테이너/서비스, 바이너리 및 `/etc/pulsar-agent` 제거 |

### 방법 2: 서명된 Debian / Ubuntu APT 저장소 (`apt upgrade` 연동)

GitHub Pages(`https://murelux.github.io/pulsar/`)에 호스팅되며, `agent/` 변경 또는 `v*` 태그 시 GitHub Actions가 자동 빌드 및 GPG 서명합니다(`4096-bit RSA`, 지문 `6A81 9355 AB20 13A2 4E00 3BD8 7189 B21D 8EAE 2A4C`).

```bash
curl -fsSL https://murelux.github.io/pulsar/pulsar-archive-keyring.gpg | sudo tee /usr/share/keyrings/pulsar-archive-keyring.gpg >/dev/null
echo "deb [signed-by=/usr/share/keyrings/pulsar-archive-keyring.gpg] https://murelux.github.io/pulsar stable main" | sudo tee /etc/apt/sources.list.d/pulsar.list >/dev/null
sudo apt update && sudo apt install -y pulsar-agent
```

최초 설치 후 `/etc/pulsar-agent/agent.env`(`0600` 권한)를 작성하고 서비스를 시작합니다:

```bash
sudo install -m 0600 /dev/null /etc/pulsar-agent/agent.env
sudo tee /etc/pulsar-agent/agent.env >/dev/null <<'EOF'
PULSAR_PUSH_URL=https://status.example.com/api/report
PULSAR_TOKEN=<NODE_TOKEN>
PULSAR_INTERVAL=15
EOF
sudo systemctl enable --now pulsar-agent
```

이후 `sudo apt update && sudo apt upgrade` 실행 시 GPG 서명 검증, 바이너리 업데이트, `pulsar-agent.service` 재시작이 자동으로 수행되며 `agent.env`와 `probes.json`은 보존됩니다.

### 선택 사항: Cloudflare Tunnel VPC 풀 모드

`wrangler.example.jsonc`를 참고해 각 호스트 Tunnel의 `127.0.0.1:9100`을 가리키는 `NODE_*` 바인딩을 추가하고, 설치 시 토큰을 비워 두거나 `-s -- --listen 127.0.0.1:9100` 옵션을 전달하세요.

---

## 수집 간격 및 리소스 사용량

- 히스토리 지표는 **1분** 단위로 Durable Object SQLite에 집계됩니다(Cloudflare Cron 최소 단위 기준).
- 기본값은 **15초 보고 / 60초 프로브**이며 새 프로브 결과가 있을 때만 지연 데이터를 전송합니다. 1초 보고·30초 프로브 대비 요청 수와 트래픽을 크게 절감합니다.

---

## 원본 Monitor 테마로 사용

빌드된 프론트엔드는 원본 [Monitor](https://github.com/monitor-probe/monitor) 패널과도 호환됩니다. `theme.tar.gz` 생성 명령:

```bash
bun run pack
```

---

## 로컬 개발

[Bun](https://bun.sh)이 필요하며 에이전트 테스트에는 Go가 필요합니다.

```bash
bun install
bun run demo         # 30개 모의 노드 로컬 미리보기
bun run lint         # oxlint
bun run test         # 프론트엔드 & Worker 단위 테스트
bun run test:agent   # Go 수집기 테스트
bun run cf:dry-run   # Worker 빌드 & dry-run 검증
bun run cf:types     # Worker 타입 생성
```

---

## 보안 및 하드닝

| 경로 | 메서드 | 접근 제어 | 비고 |
| --- | --- | --- | --- |
| `/api/nodes` | `GET` / `HEAD` | 공개 읽기 전용 | 기타 메서드는 405; `hostname`, `remark`, `token_hash`, `vpc_binding`, `provider*` 제외 |
| `/api/nodes/{id}/metrics` | `GET` / `HEAD` | 공개 읽기 전용 | 동일; TCP 지연 데이터만 반환 |
| `/api/themes/inkpond/config` | `GET` / `HEAD` | 공개 읽기 전용 | 공개 테마 설정 |
| `/api/ws` | WebSocket | 공개 읽기 전용 | 실시간 지표 브로드캐스트 |
| `/api/report` | `POST` | 노드 Bearer 토큰 | SHA-256 + 상수 시간 비교; 64 KB 제한; `x-probes-version` 변경 시에만 설정 응답 |
| `/admin`, `/api/admin/*` | 관리 | Cloudflare Access JWT | RS256, `iss`, `aud`, `exp`, `nbf`, 이메일 검증; KiwiVM `api_key` 평문 미반환 |
| `/install.sh` | `GET` | 공개 | 현재 도메인 동적 주입 |

수집기 런타임 하드닝:
- **Docker**: `FROM scratch`, `--read-only`, `--cap-drop ALL`, `no-new-privileges`, 메모리 32 MB 제한, UID/GID `65534:65534`, Docker 소켓 미마운트.
- **systemd**: `DynamicUser=yes`, `ProtectSystem=strict`, `ProtectHome=yes`, `PrivateTmp=yes`, `MemoryMax=32M`, `TasksMax=32`.

---

## 라이선스 및 감사

MIT License — [LICENSE](LICENSE) 및 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md)를 참조하세요.

- [monitor-probe/monitor](https://github.com/monitor-probe/monitor) / [monitor-theme-default](https://github.com/monitor-probe/monitor-theme-default)
- [monitor-theme-Glyphscape](https://github.com/Ethan2258/monitor-theme-Glyphscape)
- [monitor-winter-trio](https://github.com/52Lxcloud/monitor-winter-trio)
- [ascii-ghost](https://github.com/Ethan2258/ascii-ghost)
