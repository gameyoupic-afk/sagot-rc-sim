# Skywing RC 48" PP Angel F3A 30E 1.2M — 기체 자료 정리

조사일: 2026-12-28. 시뮬레이터 비행모델 입력용으로 공개 자료를 모은 것입니다.
각 항목에 출처 등급을 표시했습니다. **[공식]** 제조사/정식 판매처 표기, **[자매기종]** 같은 48" 30E 시리즈의 다른 기체 자료, **[추정]** 제원에서 계산하거나 동급 기체 관행에서 가져온 값.

## 1. 기본 제원

| 항목 | 값 | 출처 |
|---|---|---|
| 날개폭 | 1219 mm (48 in) | [공식] 제조사 |
| 전장 | 1259 mm (49.5 in) | [공식] 제조사. Probuild UK는 약 1192 mm로 표기 (측정 기준 차이로 보임) |
| 주익 면적 | 29.2 dm² (452.6 sq in) | [공식] 제조사 |
| 기체 중량 (배터리 제외) | 987 g | [공식] 제조사. 폴란드 판매처 1200 g, Probuild UK 약 1.3 kg으로 상이 |
| 비행 중량 | 약 1210 g (4S 2200 mAh 포함) | [공식] 제조사 PNP 페이지 |
| 비행 중량 (Extreme Flight 사양) | 44–46 oz = 1247–1304 g | [공식] Extreme Flight (T-Motor AM480 + 4S 2200–2600) |
| 구조 | 발사/카본 골조 위 발포 외피(PP/EPP), 카본 날개 튜브와 랜딩기어 | [공식] 여러 판매처 |
| 조종면 | 에일러론 2, 엘리베이터 1(일체형 스태빌라이저), 러더 1, 서보 4개 | [공식] |

## 2. 파워 시스템 (제조사 공장 테스트 구성)

| 항목 | 값 | 출처 |
|---|---|---|
| 모터 | Skywing/SunnySky X2820 KV860 | [공식] |
| ESC | Skywing 52 A, BEC 7.4 V/5 A | [공식] |
| 프로펠러 | 12×6.5 | [공식] |
| 스피너 | 45 mm | [공식] |
| 배터리 | 4S 2200–2600 mAh | [공식] |
| 서보 | Skywing 015HV ×4 (12 mm 폭 미니 서보, HV) | [공식]. 토크/속도 미공개. 동급 15 g HV 미니 서보 기준 약 3–4 kg·cm, 0.10 s/60° [추정] |

대체 구성: Extreme Flight는 T-Motor AM480 900KV + AM66 ESC + 13×6.5, Probuild UK는 2814/820KV + 45 A + 12×6 또는 13×6.5를 권장.

### 모터 벤치 데이터 (SunnySky 공식, 4S 14.8 V)

KV860은 SunnySky 공식 표에 없어 KV800과 KV920 사이를 보간합니다.

| 모터 | 프롭 | 최대 전류 | 전력 | 정지 추력 |
|---|---|---|---|---|
| X2820 KV800 | APC 12×6 | 32.7 A | 484 W | 2240 gf |
| X2820 KV800 | APC 13×6.5 | 40.1 A | 593 W | 2670 gf |
| X2820 KV920 | APC 12×6 | 48.4 A | 716 W | 2860 gf |
| **KV860 보간 (12×6.5)** | | **약 40–42 A** | **약 600–620 W** | **약 2500 gf** |

- 정지 추력/중량비 (1210 g 기준): **약 2.0–2.1** [추정]
- 부하 시 회전수 약 10,800 rpm, 피치 속도 약 30 m/s (107 km/h) [추정]
- ESC 52 A 한계 안에 들어감.

## 3. 세팅값 (CG, 타각)

Angel 전용 매뉴얼은 사진만 있는 조립 설명서라 수치가 없습니다. 아래는 자매기종과 F3A 관행입니다.

| 항목 | 값 | 출처 |
|---|---|---|
| CG (중립) | 날개 튜브 중심 (기체 내부에 표시) | [자매기종] 48" Extra NG, Extreme Flight 공식 |
| CG (참고) | 앞전에서 110 mm (48" MXS), 80–90 mm (48" Edge 540) | [자매기종] 각 매뉴얼 |
| CG (비공식) | MAC 28% | AliExpress 리뷰 글, 신뢰도 낮음 |
| 송신기 레이트 | Low 60% / High 100%, Expo 30% | [자매기종] 48" MXS 매뉴얼 |
| 3D 하이레이트 타각 | 에일러론 38°/37°, 엘리베이터 45–50°, 러더 45–50° | [자매기종] 48" Extra NG (3D기 기준, F3A에는 과다) |
| F3A 패턴 권장 타각 | 에일러론 10–15°, 엘리베이터 10–15°, 러더 35–45° | [추정] F3A 포럼·매뉴얼 관행 |
| F3A 권장 Expo | 에일러론/엘리베이터 10–30%, 러더 40–60% | [추정] |

## 4. 비행모델용 도출값 (보내주신 초안 검토)

| 파라미터 | 초안 값 | 검토 결과 |
|---|---|---|
| 질량 m | 1.21–1.26 kg | 일치. 4S 2200은 1.21, 2600은 약 1.25 kg |
| 익면하중 | 41.4 g/dm² | 일치 (1210/29.2) |
| 가로세로비 AR | 5.09 | 일치 |
| MAC | 0.240 m | S/b 근사. 테이퍼 날개라 실제 MAC은 0.245–0.25 m 정도. 실측 권장 |
| 익형 | NACA 0012–0014 | 타당. F3A는 대칭 12–15% |
| CLα | 4.2–4.5 /rad | 타당. Helmbold 식으로 4.5 /rad |
| CD0 | 0.035–0.045 | 타당. 발포 외피·고정기어·휠팬츠 포함이면 0.04–0.05 쪽 추천 |
| CLmax | 1.05–1.15 | 타당. Re ≈ 3×10⁵ 대칭익형 |
| 오스왈드 e | 0.80 | 타당 |
| 정적 여유 SM | 5–8% | 타당. 제조사 중립 CG는 튜브 중심이므로 비행 후 조정 |
| T/W | 1.7–2.0 (정지추력 2.1–2.4 kgf) | 약간 낮음. 벤치 데이터 보간으로 정지추력 약 2.5 kgf, **T/W 2.0–2.1** 추천 |
| 관성 모멘트 | 0.045 / 0.065 / 0.095 kg·m² | Ixx 타당. Iyy는 0.07–0.09, Izz는 Ixx+Iyy 근사로 0.11–0.13 추천 |
| 실속 속도 | (없음) | 추가: 약 7.8 m/s (28 km/h), CLmax 1.1 기준 |

## 5. 찾지 못한 것 (실기 실측 필요)

보유하신 실제 기체에서 재면 가장 정확합니다.

1. 주익 루트/팁 시위, 에일러론 시위 비율, 에일러론 스팬
2. 수평미익 스팬·시위, 엘리베이터 시위 비율, 수직미익/러더 치수
3. 주익 앞전에서 CG까지 거리 (현재 비행 세팅), 날개 튜브 중심까지 거리
4. 주익 앞전에서 수평미익 25% 시위까지 거리 (꼬리 모멘트 암)
5. 각 조종면 실제 타각 (mm 또는 도), 사용 중인 Expo·듀얼레이트
6. 실제 비행 중량 (배터리 포함), 배터리 위치
7. 모터 다운/사이드 스러스트 각 (F3A는 보통 0–2° 우측)
8. 사용하시는 모터·프롭·배터리 (공장 구성과 다른지)

## 출처

- 제조사: https://www.skywing-rc.com/product_89344.html , https://www.skywing-rc.com/product_89739.html
- 제조사 조립 설명서(사진): https://extremeflightrc.com/cdn/shop/files/48_PP_instructions.pdf
- 제조사 설치 영상: https://www.youtube.com/watch?v=L2_i3CZZyQs (RC SKYWING 채널, 8분 22초)
- Extreme Flight Angel: https://extremeflightrc.com/products/sw-48-angel-f3a-white-red
- Extreme Flight 48" Extra NG (CG·타각): https://extremeflightrc.com/products/sw-48-extra-ng-white-red-a-pnp
- Probuild UK: https://www.probuild-uk.co.uk/products/skywing-48-angel-f3a-blue
- Hobby Pros Depot (PNP 비행중량): https://www.hobbyprosdepot.com/product-p/skw48ppangelapnpwo.htm
- Hoellein (독일): https://hoelleinshop.com/en/products/angel-48-kunstflugmodell-rot-spw-1219mm-hybridbauweise
- SkyRaccoon 제원: https://www.skyraccoon.com/aircraft/angel-48-3628
- SunnySky X2820 벤치 데이터: https://en.rcsunnysky.com/x-fixedwingseries/1104.html
- Skywing 48" MXS 매뉴얼 (CG 110 mm, 레이트): https://www.manualslib.com/manual/1788618/Rc-Groups-Skywing-S-48-Inch-Scale-Mxs.html
- Skywing 48" Edge 540 매뉴얼 (CG 80–90 mm): https://www.skyraccoon.com/assets/pdf/Edge-540-48_2647.pdf
- F3A 타각 관행: https://www.rcuniverse.com/forum/rc-pattern-flying-101/10108702-initial-control-throws-pattern-plane.html
