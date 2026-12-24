export type PlatformName = "instagram" | "x" | "youtube";

export type PostStatus =
  | "draft"
  | "pending_approval"
  | "rejected"
  | "approved"
  | "held"
  | "publishing"
  | "published"
  | "partial_failure";

export interface MediaItem {
  id: string;
  name: string;
  contentType: string;
  size: number;
  url: string;
  previewUrl?: string;
}

export interface InstagramDraft {
  enabled: boolean;
  format: "feed" | "reel";
  caption: string;
  hashtags: string[];
  publishStatus?: "pending" | "published" | "failed";
  publishError?: string;
  externalId?: string;
}

export interface XDraft {
  enabled: boolean;
  text: string;
  publishStatus?: "pending" | "published" | "failed";
  publishError?: string;
  externalId?: string;
}

export interface YouTubeDraft {
  enabled: boolean;
  format: "video" | "shorts";
  title: string;
  description: string;
  tags: string[];
  thumbnailUrl?: string;
  publishStatus?: "pending" | "published" | "failed";
  publishError?: string;
  externalId?: string;
}

export interface ApprovalRecord {
  uid: string;
  email: string;
  name: string;
  approvedAt: string;
}

export interface RejectionRecord {
  uid: string;
  email: string;
  name: string;
  targetPlatform: string;
  recommendation: string;
  rejectedAt: string;
}

export interface BandPost {
  id: string;
  ownerId: string;
  ownerEmail: string;
  ownerName: string;
  memo: string;
  status: PostStatus;
  scheduleMode: "immediate" | "scheduled";
  scheduledAt?: string;
  requiredApprovals: number;
  approvals: ApprovalRecord[];
  rejections: RejectionRecord[];
  platforms: {
    instagram: InstagramDraft;
    x: XDraft;
    youtube: YouTubeDraft;
  };
  media: MediaItem[];
  createdAt: string;
  updatedAt: string;
}

export interface BandMember {
  id: string;
  email: string;
  displayName: string;
  role: "admin" | "member";
  instrument: string;
  createdAt: string;
}

export interface BandSettings {
  bandName: string;
  bandHandle: string;
  requiredApprovals: number;
  lineGroupEnabled: boolean;
  updatedAt: string;
}
