import { Input } from "@base-ui/react/input";
import { Button } from "@base-ui/react/button";
import React, { useState } from "react";
import { Check } from "lucide-react";
import {
  ColorArea,
  ColorSlider,
  ColorThumb,
  SliderTrack,
  parseColor,
} from "react-aria-components";

export default function Palette({ initial, apply }) {
  const [color, setColor] = useState(() => parseColor(initial).toFormat("hsb"));
  const hex = color.toString("hex");
  return (
    <>
      <ColorArea
        aria-label="채도와 밝기"
        className="color-plane"
        value={color}
        onChange={setColor}
        xChannel="saturation"
        yChannel="brightness"
      >
        <ColorThumb className="color-point" />
      </ColorArea>
      <ColorSlider
        aria-label="색상"
        channel="hue"
        value={color}
        onChange={setColor}
      >
        <SliderTrack className="color-track">
          <ColorThumb className="color-point" />
        </SliderTrack>
      </ColorSlider>
      <div className="color-chips">
        {[
          "#FFFFFF",
          "#E8DCC6",
          "#9FB4C8",
          "#B6C1A3",
          "#E7A19D",
          "#313C55",
          "#242424",
        ].map((c) => (
          <Button
            key={c}
            aria-label={c}
            aria-pressed={hex.toUpperCase() === c}
            style={{ background: c }}
            onClick={() => setColor(parseColor(c).toFormat("hsb"))}
          >
            {hex.toUpperCase() === c && <Check aria-hidden="true" />}
          </Button>
        ))}
      </div>
      <div className="row">
        <Input
          aria-label="색상 코드"
          key={hex}
          defaultValue={hex}
          maxLength={7}
          onChange={(e) => {
            if (/^#[a-f0-9]{6}$/i.test(e.target.value))
              setColor(parseColor(e.target.value).toFormat("hsb"));
          }}
        />
        <Button className="push dark" onClick={() => apply(hex)}>
          색상 적용
        </Button>
      </div>
    </>
  );
}
