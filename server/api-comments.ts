import type { DocComment } from "../shared/rpc";
import { createCodedError } from "../shared/errors";
import { httpRequest } from "./http-client";
import { extractDocumentId } from "./drive-utils";
import { DRIVE_API, type AuthHeadersFn } from "./api-common";

export async function listComments(authHeaders: AuthHeadersFn, rawDocId: string): Promise<{ documentId: string; comments: DocComment[] }> {
  const headers = await authHeaders();
  const documentId = extractDocumentId(rawDocId);
  const params = new URLSearchParams({
    fields:
      "comments(id,author(displayName,emailAddress),content,createdTime,resolved,quotedFileContent(value),replies(author(displayName),content,createdTime))",
    pageSize: "100",
  });

  const resp = await httpRequest(
    `${DRIVE_API}/files/${encodeURIComponent(documentId)}/comments?${params.toString()}`,
    { headers },
  );
  const data = JSON.parse(resp.body.toString("utf8")) as {
    comments?: Array<{
      id?: string;
      author?: { displayName?: string; emailAddress?: string };
      content?: string;
      createdTime?: string;
      resolved?: boolean;
      quotedFileContent?: { value?: string };
      replies?: Array<{
        author?: { displayName?: string };
        content?: string;
        createdTime?: string;
      }>;
    }>;
  };

  const comments: DocComment[] = (data.comments ?? []).map((c) => ({
    id: c.id ?? "",
    author: c.author?.displayName ?? c.author?.emailAddress ?? "Unknown",
    content: c.content ?? "",
    quotedText: c.quotedFileContent?.value ?? null,
    resolved: Boolean(c.resolved),
    createdTime: c.createdTime ?? null,
    replies: (c.replies ?? []).map((r) => ({
      author: r.author?.displayName ?? "Unknown",
      content: r.content ?? "",
      createdTime: r.createdTime ?? null,
    })),
  }));

  return { documentId, comments };
}

export async function createComment(authHeaders: AuthHeadersFn, input: {
  documentId: string;
  content: string;
  quotedText?: string;
}): Promise<DocComment> {
  const content = String(input.content ?? "");
  if (!content.trim()) {
    throw createCodedError("ERR_COMMENT_CONTENT_REQUIRED");
  }
  const headers = await authHeaders({
    "Content-Type": "application/json; charset=utf-8",
  });
  const documentId = extractDocumentId(input.documentId);
  const body: Record<string, unknown> = { content };
  const quotedText = (input.quotedText ?? "").trim();
  if (quotedText) {
    body.quotedFileContent = { value: quotedText };
  }
  const params = new URLSearchParams({
    fields:
      "id,author(displayName,emailAddress),content,createdTime,resolved,quotedFileContent(value),replies(author(displayName),content,createdTime)",
  });
  const resp = await httpRequest(
    `${DRIVE_API}/files/${encodeURIComponent(documentId)}/comments?${params.toString()}`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    },
  );
  const raw = JSON.parse(resp.body.toString("utf8")) as {
    id?: string;
    author?: { displayName?: string; emailAddress?: string };
    content?: string;
    createdTime?: string;
    resolved?: boolean;
    quotedFileContent?: { value?: string };
    replies?: Array<{
      author?: { displayName?: string; emailAddress?: string };
      content?: string;
      createdTime?: string;
    }>;
  };
  return {
    id: raw.id ?? "",
    author: raw.author?.displayName ?? raw.author?.emailAddress ?? "Unknown",
    content: raw.content ?? "",
    quotedText: raw.quotedFileContent?.value ?? null,
    resolved: Boolean(raw.resolved),
    createdTime: raw.createdTime ?? null,
    replies: (raw.replies ?? []).map((r) => ({
      author: r.author?.displayName ?? r.author?.emailAddress ?? "Unknown",
      content: r.content ?? "",
      createdTime: r.createdTime ?? null,
    })),
  };
}

export async function replyComment(authHeaders: AuthHeadersFn, input: {
  documentId: string;
  commentId: string;
  content?: string;
  action?: "resolve" | "reopen";
}): Promise<{
  id: string;
  author: string;
  content: string;
  createdTime: string | null;
  action: string | null;
}> {
  const commentId = String(input.commentId ?? "").trim();
  if (!commentId) {
    throw createCodedError("ERR_COMMENT_ID_REQUIRED");
  }
  const content = String(input.content ?? "");
  const action = input.action;
  if (!action && !content.trim()) {
    throw createCodedError("ERR_COMMENT_CONTENT_REQUIRED");
  }
  const headers = await authHeaders({
    "Content-Type": "application/json; charset=utf-8",
  });
  const documentId = extractDocumentId(input.documentId);
  const body: Record<string, unknown> = {};
  if (action) body.action = action;
  if (content.trim()) body.content = content;
  const params = new URLSearchParams({
    fields: "id,author(displayName,emailAddress),content,createdTime,action",
  });
  const resp = await httpRequest(
    `${DRIVE_API}/files/${encodeURIComponent(documentId)}/comments/${encodeURIComponent(commentId)}/replies?${params.toString()}`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(body),
    },
  );
  const raw = JSON.parse(resp.body.toString("utf8")) as {
    id?: string;
    author?: { displayName?: string; emailAddress?: string };
    content?: string;
    createdTime?: string;
    action?: string;
  };
  return {
    id: raw.id ?? "",
    author: raw.author?.displayName ?? raw.author?.emailAddress ?? "Unknown",
    content: raw.content ?? "",
    createdTime: raw.createdTime ?? null,
    action: raw.action ?? null,
  };
}

