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
