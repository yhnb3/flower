import { Button } from "@base-ui/react/button";
import Wordmark from "../../design-system/Wordmark.jsx";
import React from "react";
import { SignInButton, SignUpButton } from "@clerk/react";
import { LogIn, UserPlus } from "lucide-react";
import PageState from "../PageState/PageState.jsx";
import "./SignedOutState.css";

export default function SignedOutState() {
  return (
    <PageState
      title={<Wordmark />}
      description="로그인하면 폴더별로 할 일과 메모를 정리하고 Studio에서 의류 도식화를 편집할 수 있어요."
      action={
        <div className="auth-actions">
          <SignInButton mode="modal">
            <Button className="ui-button" data-tone="primary">
              <LogIn aria-hidden="true" size={18} />
              로그인
            </Button>
          </SignInButton>
          <SignUpButton mode="modal">
            <Button className="ui-button">
              <UserPlus aria-hidden="true" size={18} />
              계정 만들기
            </Button>
          </SignUpButton>
        </div>
      }
    />
  );
}
