import React, { useEffect, useRef } from 'react';

export interface BankChallengeInfo {
  url: string;
  creq: string;
}

/** Bank confirmation screen (3DS): the bank expects a form POST inside an iframe. */
export function BankChallenge({ info }: { info: BankChallengeInfo }) {
  const formRef = useRef<HTMLFormElement | null>(null);

  useEffect(() => {
    formRef.current?.submit();
  }, [info.url, info.creq]);

  return (
    <div className="space-y-2.5">
      <div className="rounded-xl border border-[#F0DCAD] bg-[#FFFDF7] p-3 text-xs leading-relaxed text-[#6B4B06]">
        <strong>Seu banco pediu uma confirmação.</strong> Conclua abaixo em até 5 minutos e não feche
        esta janela. O resultado aparece sozinho.
      </div>
      <iframe
        name="bank-challenge"
        title="Confirmação do banco"
        className="h-[440px] w-full rounded-xl border border-[#DFD2E3] bg-white"
      />
      <form ref={formRef} method="post" action={info.url} target="bank-challenge" className="hidden">
        <input type="hidden" name="creq" value={info.creq} readOnly />
      </form>
    </div>
  );
}
