import React, { useRef, useState } from "react";
import { Dialog } from "@base-ui/react/dialog";
import { Radio } from "@base-ui/react/radio";
import { RadioGroup } from "@base-ui/react/radio-group";
import { Check, SunMoon, X } from "lucide-react";
import "./ThemeMenu.css";

const themes = [
  { id: "light", name: "기존 라이트", description: "밝고 따뜻한 기본 화면" },
  {
    id: "navy",
    name: "네이비 데스크",
    description: "차분하고 집중하기 좋은 다크",
  },
  { id: "mauve", name: "모브 잉크", description: "부드럽고 개성 있는 다크" },
];

export default function ThemeMenu({ activeTheme, onThemeChange }) {
  const [isOpen, setIsOpen] = useState(false);
  const menu = useRef(null);
  const selected = useRef(null);
  const active = themes.find((theme) => theme.id === activeTheme) ?? themes[0];

  function jumpToEnd(event) {
    if (!["Home", "End"].includes(event.key)) return;
    event.preventDefault();
    const theme = event.key === "Home" ? themes[0] : themes.at(-1);
    onThemeChange(theme.id);
    menu.current.querySelector(`[data-theme-option="${theme.id}"]`).focus();
  }

  return (
    <div className="theme-menu" ref={menu}>
      <Dialog.Root open={isOpen} onOpenChange={setIsOpen}>
        <Dialog.Trigger
          className="theme-menu-trigger"
          aria-label={`테마 선택, 현재 ${active.name}`}
        >
          <SunMoon aria-hidden="true" size={17} />
          <span>테마</span>
          <i className="theme-current" aria-hidden="true" />
        </Dialog.Trigger>
        <Dialog.Portal container={menu}>
          <Dialog.Backdrop className="theme-menu-backdrop" />
          <Dialog.Popup className="theme-menu-panel" initialFocus={selected}>
            <header className="theme-menu-header">
              <div>
                <Dialog.Title>화면 테마</Dialog.Title>
                <Dialog.Description>
                  선택한 테마는 이 브라우저에 저장됩니다.
                </Dialog.Description>
              </div>
              <Dialog.Close aria-label="테마 메뉴 닫기">
                <X aria-hidden="true" size={18} />
              </Dialog.Close>
            </header>
            <RadioGroup
              className="theme-menu-options"
              aria-label="화면 테마"
              value={active.id}
              onValueChange={onThemeChange}
              onKeyDown={jumpToEnd}
            >
              {themes.map((theme) => (
                <Radio.Root
                  key={theme.id}
                  value={theme.id}
                  ref={active.id === theme.id ? selected : null}
                  className="theme-menu-option"
                  data-theme-option={theme.id}
                  onClick={() => setIsOpen(false)}
                >
                  <span className="theme-menu-swatches" aria-hidden="true">
                    <span className="theme-menu-swatch is-canvas" />
                    <span className="theme-menu-swatch is-surface" />
                    <span className="theme-menu-swatch is-accent" />
                  </span>
                  <span className="theme-menu-option-copy">
                    <strong>{theme.name}</strong>
                    <small>{theme.description}</small>
                  </span>
                  <span className="theme-menu-check" aria-hidden="true">
                    {activeTheme === theme.id ? <Check size={18} /> : null}
                  </span>
                </Radio.Root>
              ))}
            </RadioGroup>
          </Dialog.Popup>
        </Dialog.Portal>
      </Dialog.Root>
    </div>
  );
}
