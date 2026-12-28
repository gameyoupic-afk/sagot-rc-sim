# 사곶리 RC 비행 시뮬레이터

경기도 화성시 서신면 사곶리 비행장을 실제 위성영상(Esri World Imagery)과 지형(AWS Terrain Tiles)으로 재현한 브라우저 RC 비행 시뮬레이터입니다.

- 기체: Skywing 48" PP Angel F3A (기체 파라미터 `data/aircraft/`)
- 조종: USB 송신기 / 게임패드 / 키보드 (설정 화면에서 선택·보정)
- 조형물(주차 차량 등): `data/scene/objects.json` — 게임 내 `E` 키 편집기에서 내보내기 후 붙여넣기

## 로컬 실행

```
node tools/server.js 8765
```
그 뒤 http://localhost:8765 를 엽니다.

## 기체 추가

1. `data/aircraft/<id>.json` 파라미터 파일 작성 (기존 파일 참고)
2. `data/aircraft/index.json` 의 `aircraft` 배열에 항목 추가
3. 설정 화면의 기체 목록에 자동으로 나타납니다.

## 출처

위성영상 © Esri, Maxar, Earthstar Geographics 등 (Esri World Imagery, 런타임 로딩). 지형: Mapzen/AWS Terrain Tiles.

## 기체 3D 모델 (glTF)

`models/skywing-angel-48.glb` 는 `tools/build_angel_blender.py` 가 Blender(5.x) 안에서 절차적으로 만들고 텍스처로 도색해 내보낸 파일입니다.

```powershell
& "C:\Program Files\Blender Foundation\Blender 5.3\blender.exe" -b -P tools/build_angel_blender.py -- --out models/skywing-angel-48.glb --preview preview
```

- 좌표계: Blender 에서 기수 -Y, 위 +Z 로 만들고 Y-up glTF 로 내보냄 → 등록 항목의 `rotation_deg: [0, 90, 0]` 이 기수를 +X 로 맞춤.
- 움직이는 부품 이름: `prop`, `ail_l`, `ail_r`, `elev`, `rud`, `wheel_l`, `wheel_r` (원점이 힌지선). 외부에서 만든 glb 도 같은 이름을 쓰면 그대로 움직입니다.
- `data/aircraft/skywing-angel-48.json` 의 `gear.contact_points` / `hull_points` 는 모델의 바퀴·날개끝 위치와 맞춰 둡니다.
