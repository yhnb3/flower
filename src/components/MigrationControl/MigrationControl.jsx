import { Button } from "@base-ui/react/button";
import React from "react";
import { UploadCloud } from "lucide-react";
import "./MigrationControl.css";

export default function MigrationControl({ status, onMigrate }) {
  if (status === "unavailable") return null;
  const isAvailable = status === "available";

  return (
    <Button
      className="ui-button legacy-update-button"
      type="button"
      disabled={!isAvailable}
      onClick={onMigrate}
      title={
        isAvailable
          ? "이 브라우저의 플래너를 계정에 저장합니다"
          : "이 브라우저의 작업을 계정에 저장하고 있습니다"
      }
    >
      <UploadCloud aria-hidden="true" size={16} />
      {status === "saving" ? "가져오는 중" : "기존 데이터 가져오기"}
    </Button>
  );
}
