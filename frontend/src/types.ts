export type DevProfileKey = "partner1" | "partner2" | "guest3";

export interface AuthConfig {
  dev_auth: boolean;
  bot_username: string;
}

export interface User {
  id: number;
  telegram_user_id: number;
  display_name: string;
  username: string | null;
}

export interface AuthSession {
  access_token: string;
  token_type: "bearer";
  user: User;
}

export interface MemberState {
  user_id: number;
  display_name: string;
  role: "creator" | "partner";
  has_added_in_round: boolean;
  is_me: boolean;
}

export interface LastDraw {
  round_number: number;
  title: string;
  drawn_at: string;
  drawn_by_name: string;
}

export interface RoomState {
  id: string;
  invite_code: string;
  bag_count: number;
  round_number: number;
  round_status: "collecting" | "drawn";
  member_count: number;
  my_added_in_round: boolean;
  can_draw: boolean;
  members: MemberState[];
  last_draw: LastDraw | null;
}

export interface RoomSummary {
  id: string;
  invite_code: string;
  bag_count: number;
  round_number: number;
  member_count: number;
  partner_names: string[];
  can_draw: boolean;
  last_seen_at: string;
}
