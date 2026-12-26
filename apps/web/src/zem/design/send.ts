import { AuthOrchestrationOperateScope } from "@t3tools/contracts/auth";
import type { ScopedThreadRef } from "@t3tools/contracts/environment";
import type { PreviewAnnotationPayload } from "@t3tools/contracts/ipc";

import { readComposerImageBytes } from "~/components/chat/composerAttachmentFiles";
import { type ComposerImageAttachment, useComposerDraftStore } from "~/composerDraftStore";
import { capturePreviewAnnotationScreenshot } from "~/lib/previewAnnotation";
import { readEnvironmentScope } from "~/state/session";

export type SendAnnotation = (
  annotation: PreviewAnnotationPayload,
  image: ComposerImageAttachment | null,
) => void;

export type DeliveryResult = "sent" | "drafted";

/**
 * The same steps the built-in element picker takes: the annotation and its crop go into the
 * thread's draft, then send when this client may operate the thread.
 */
export async function deliverDesignAnnotation(
  threadRef: ScopedThreadRef,
  picked: PreviewAnnotationPayload,
  onSendAnnotation: SendAnnotation | undefined,
): Promise<DeliveryResult> {
  const capture = capturePreviewAnnotationScreenshot(picked);
  const annotation = capture.status === "failed" ? { ...picked, screenshot: null } : picked;
  if (capture.status === "captured") await readComposerImageBytes(capture.file);
  const draft = useComposerDraftStore.getState();
  draft.addPreviewAnnotation(threadRef, annotation);
  const file = capture.status === "captured" ? capture.file : null;
  const image =
    file && annotation.screenshot
      ? ({
          type: "image",
          id: annotation.id,
          name: file.name,
          mimeType: file.type,
          sizeBytes: file.size,
          previewUrl: annotation.screenshot.dataUrl,
          file,
        } satisfies ComposerImageAttachment)
      : null;
  if (image) draft.addImage(threadRef, image);
  if (
    onSendAnnotation &&
    readEnvironmentScope(threadRef.environmentId, AuthOrchestrationOperateScope)
  ) {
    onSendAnnotation(annotation, image);
    return "sent";
  }
  return "drafted";
}
