import React, { useContext } from "react";
import { Select } from "@base-ui/react/select";
import { Check, ChevronDown } from "lucide-react";
import "./select.css";
import { OverlayContainer } from "../design-system/controls.jsx";

export default function StudioSelect({
  label,
  items,
  value,
  defaultValue,
  onValueChange,
  container,
}) {
  const shell = useContext(OverlayContainer);
  return (
    <Select.Root
      items={items}
      value={value}
      defaultValue={defaultValue}
      onValueChange={onValueChange}
    >
      <Select.Trigger aria-label={label} className="studio-select">
        <Select.Value />
        <Select.Icon>
          <ChevronDown aria-hidden="true" />
        </Select.Icon>
      </Select.Trigger>
      <Select.Portal container={container ?? shell}>
        <Select.Positioner
          className="studio-select-position"
          positionMethod="fixed"
          sideOffset={5}
          alignItemWithTrigger={false}
        >
          <Select.Popup className="studio-options">
            {items.map((item) => (
              <Select.Item
                className="studio-option"
                key={item.value}
                value={item.value}
              >
                <Select.ItemText>{item.label}</Select.ItemText>
                <Select.ItemIndicator>
                  <Check size={16} aria-hidden="true" />
                </Select.ItemIndicator>
              </Select.Item>
            ))}
          </Select.Popup>
        </Select.Positioner>
      </Select.Portal>
    </Select.Root>
  );
}
