# 공통 컴포넌트

일반 UI는 `@base-ui/react`의 컴포넌트를 각 모듈에서 직접 가져옵니다. `src/styles.css`에 정의한 세 가지 테마와 `controls.css`의 공통 스타일을 사용합니다.

| 용도 | 외부 컴포넌트 | 적용 방법 |
| --- | --- | --- |
| 버튼 | Button, Toggle | 공통 버튼에 `className="ui-button"`과 필요한 경우 `data-tone="primary"` 또는 `"danger"`를 지정합니다. 폼 제출에는 `type="submit"`을 지정합니다. |
| 입력 | Input, Field.Control | 일반 입력에 `ui-field`를 사용합니다. 여러 줄 입력에는 `Field.Control`의 render 속성으로 textarea를 전달합니다. |
| 진행률 | Progress | Root에 완료 수와 전체 수를 전달합니다. Track과 Indicator가 비율을 표시합니다. |
| 대화상자 | Dialog | controls.jsx가 Base UI의 Portal, Backdrop, Popup을 조합합니다. open과 onClose로 제어하고 title 또는 aria-labelledby를 지정합니다. |
| 테마 선택 | Dialog, RadioGroup, Radio | 테마 메뉴 내부에 포털을 배치해 테마 변수와 위치를 유지합니다. |
| Studio 드롭다운 | Select | StudioSelect에 label, items, value, onValueChange를 전달합니다. |
| 원단 색상 | React Aria ColorArea, ColorSlider | Palette에 initial과 apply를 전달합니다. 색상표를 열 때 불러옵니다. |
| 폴더 정렬 | dnd-kit | Base UI 버튼을 드래그 손잡이로 사용합니다. |

Studio 편집기의 툴바와 옵션은 Shadow DOM에 React 포털로 렌더링합니다. 캔버스 엔진이 직접 사용하는 요소의 ID를 유지하고 편집기 스타일은 editor.css에 둡니다. 편집기 내부의 대화상자는 브라우저의 최상위 표시 계층과 모바일 키보드 위치 보정을 위해 네이티브 dialog를 사용합니다. 글자 정렬과 내보내기 형식은 dialog 안에, 선 굵기는 ShadowRoot 안에 StudioSelect의 팝업을 렌더링합니다.
