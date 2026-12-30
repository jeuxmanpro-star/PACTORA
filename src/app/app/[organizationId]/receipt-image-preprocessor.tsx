"use client";

import { useRef } from "react";
import { PaperPic } from "@paperpic/react";
import type { ExportedImage, PaperPicInstance, ToolId } from "@paperpic/react";
import "@paperpic/react/style.css";

const RECEIPT_TOOLS: ToolId[] = ["perspective", "crop", "rotate", "finish"];

export function ReceiptImagePreprocessor({file,onApply,onError}:{file:File;onApply:(result:ExportedImage)=>void;onError:()=>void}) {
  const viewer=useRef<PaperPicInstance>(null);
  function prepareForReading() {
    viewer.current?.edit();
    viewer.current?.setFinish({mode:"mono"});
  }
  return <div className="receipt-image-preprocessor" style={{height:480,minHeight:360}}>
    <PaperPic ref={viewer} src={file} alt="Photo du justificatif à redresser avant reconnaissance"
      tools={RECEIPT_TOOLS} maxOutputSize={2400} onLoad={prepareForReading} onApply={onApply} onError={onError}/>
  </div>;
}
