
export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[]

export type Database = {
  
  "graphql_public": {
          Tables: {
            [_ in never]: never
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "graphql":
{ Args: { "extensions"?: Json,"operationName"?: string,"query"?: string,"variables"?: Json }; Returns: Json
                           }
          }
          Enums: {
            [_ in never]: never
          }
          CompositeTypes: {
            [_ in never]: never
          }
        },"public": {
          Tables: {
            "audit_log": {
                  Row: {
                    "action": string,"actor_id": string | null,"created_at": string,"details": NonNullable<Json>,"entity": string,"entity_id": string | null,"id": number
                  }
                  ComputedFields: never
                  Insert: {
                    "action": string,"actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"entity": string,"entity_id"?: string | null,"id"?: never
                  }
                  Update: {
                    "action"?: string,"actor_id"?: string | null,"created_at"?: string,"details"?: NonNullable<Json>,"entity"?: string,"entity_id"?: string | null,"id"?: never
                  }
                  Relationships: [
                    
                  ]
                },"bookings": {
                  Row: {
                    "amount_paise": number,"confirmed_at": string | null,"created_at": string,"currency": string,"email_sent_at": string | null,"event_id": string,"expires_at": string,"id": string,"payment_provider": string,"razorpay_order_id": string | null,"razorpay_payment_id": string | null,"reminder_sent_at": string | null,"seat_ids": (string)[],"status": Database["public"]['Enums']["booking_status"],"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount_paise": number,"confirmed_at"?: string | null,"created_at"?: string,"currency"?: string,"email_sent_at"?: string | null,"event_id": string,"expires_at": string,"id"?: string,"payment_provider"?: string,"razorpay_order_id"?: string | null,"razorpay_payment_id"?: string | null,"reminder_sent_at"?: string | null,"seat_ids": (string)[],"status"?: Database["public"]['Enums']["booking_status"],"updated_at"?: string,"user_id": string
                  }
                  Update: {
                    "amount_paise"?: number,"confirmed_at"?: string | null,"created_at"?: string,"currency"?: string,"email_sent_at"?: string | null,"event_id"?: string,"expires_at"?: string,"id"?: string,"payment_provider"?: string,"razorpay_order_id"?: string | null,"razorpay_payment_id"?: string | null,"reminder_sent_at"?: string | null,"seat_ids"?: (string)[],"status"?: Database["public"]['Enums']["booking_status"],"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "bookings_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "bookings_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"events": {
                  Row: {
                    "banner_path": string | null,"cancel_notified_at": string | null,"cancelled_at": string | null,"category": string,"city": string,"created_at": string,"description": string,"first_sale_at": string | null,"fts": unknown,"host_name": string,"id": string,"organizer_id": string,"published_at": string | null,"starts_at": string,"status": Database["public"]['Enums']["event_status"],"title": string,"updated_at": string,"venue": string
                  }
                  ComputedFields: never
                  Insert: {
                    "banner_path"?: string | null,"cancel_notified_at"?: string | null,"cancelled_at"?: string | null,"category": string,"city": string,"created_at"?: string,"description"?: string,"first_sale_at"?: string | null,"fts"?: never,"host_name": string,"id"?: string,"organizer_id"?: string,"published_at"?: string | null,"starts_at": string,"status"?: Database["public"]['Enums']["event_status"],"title": string,"updated_at"?: string,"venue": string
                  }
                  Update: {
                    "banner_path"?: string | null,"cancel_notified_at"?: string | null,"cancelled_at"?: string | null,"category"?: string,"city"?: string,"created_at"?: string,"description"?: string,"first_sale_at"?: string | null,"fts"?: never,"host_name"?: string,"id"?: string,"organizer_id"?: string,"published_at"?: string | null,"starts_at"?: string,"status"?: Database["public"]['Enums']["event_status"],"title"?: string,"updated_at"?: string,"venue"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "events_organizer_id_fkey"
      columns: ["organizer_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"organizer_requests": {
                  Row: {
                    "created_at": string,"id": string,"note": string | null,"org_name": string,"reviewed_at": string | null,"reviewed_by": string | null,"status": Database["public"]['Enums']["request_status"],"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"note"?: string | null,"org_name": string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["request_status"],"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"note"?: string | null,"org_name"?: string,"reviewed_at"?: string | null,"reviewed_by"?: string | null,"status"?: Database["public"]['Enums']["request_status"],"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "organizer_requests_reviewed_by_fkey"
      columns: ["reviewed_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "organizer_requests_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"price_tiers": {
                  Row: {
                    "color": string,"event_id": string,"id": string,"name": string,"price_paise": number,"sort": number
                  }
                  ComputedFields: never
                  Insert: {
                    "color"?: string,"event_id": string,"id"?: string,"name": string,"price_paise": number,"sort"?: number
                  }
                  Update: {
                    "color"?: string,"event_id"?: string,"id"?: string,"name"?: string,"price_paise"?: number,"sort"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "price_tiers_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    }
                  ]
                },"profiles": {
                  Row: {
                    "avatar_url": string | null,"created_at": string,"full_name": string | null,"id": string,"org_name": string | null,"role": Database["public"]['Enums']["user_role"],"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "avatar_url"?: string | null,"created_at"?: string,"full_name"?: string | null,"id": string,"org_name"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"updated_at"?: string
                  }
                  Update: {
                    "avatar_url"?: string | null,"created_at"?: string,"full_name"?: string | null,"id"?: string,"org_name"?: string | null,"role"?: Database["public"]['Enums']["user_role"],"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"reviews": {
                  Row: {
                    "body": string,"created_at": string,"event_id": string,"id": string,"rating": number,"updated_at": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "body"?: string,"created_at"?: string,"event_id": string,"id"?: string,"rating": number,"updated_at"?: string,"user_id"?: string
                  }
                  Update: {
                    "body"?: string,"created_at"?: string,"event_id"?: string,"id"?: string,"rating"?: number,"updated_at"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reviews_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reviews_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                },"seats": {
                  Row: {
                    "booking_id": string | null,"event_id": string,"held_by": string | null,"held_until": string | null,"id": string,"row_label": string,"seat_number": number,"status": Database["public"]['Enums']["seat_status"],"tier_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id"?: string | null,"event_id": string,"held_by"?: string | null,"held_until"?: string | null,"id"?: string,"row_label": string,"seat_number": number,"status"?: Database["public"]['Enums']["seat_status"],"tier_id": string
                  }
                  Update: {
                    "booking_id"?: string | null,"event_id"?: string,"held_by"?: string | null,"held_until"?: string | null,"id"?: string,"row_label"?: string,"seat_number"?: number,"status"?: Database["public"]['Enums']["seat_status"],"tier_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "seats_booking_fk"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "seats_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "seats_held_by_fkey"
      columns: ["held_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "seats_tier_id_fkey"
      columns: ["tier_id"]
isOneToOne: false
      referencedRelation: "price_tiers"
      referencedColumns: ["id"]
    }
                  ]
                },"tickets": {
                  Row: {
                    "booking_id": string,"checked_in_at": string | null,"checked_in_by": string | null,"code": string,"created_at": string,"event_id": string,"id": string,"qr_path": string | null,"seat_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "booking_id": string,"checked_in_at"?: string | null,"checked_in_by"?: string | null,"code"?: string,"created_at"?: string,"event_id": string,"id"?: string,"qr_path"?: string | null,"seat_id": string,"user_id": string
                  }
                  Update: {
                    "booking_id"?: string,"checked_in_at"?: string | null,"checked_in_by"?: string | null,"code"?: string,"created_at"?: string,"event_id"?: string,"id"?: string,"qr_path"?: string | null,"seat_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "tickets_booking_id_fkey"
      columns: ["booking_id"]
isOneToOne: false
      referencedRelation: "bookings"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_checked_in_by_fkey"
      columns: ["checked_in_by"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_event_id_fkey"
      columns: ["event_id"]
isOneToOne: false
      referencedRelation: "events"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_seat_id_fkey"
      columns: ["seat_id"]
isOneToOne: true
      referencedRelation: "seats"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "tickets_user_id_fkey"
      columns: ["user_id"]
isOneToOne: false
      referencedRelation: "profiles"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "admin_organizer_requests":
{ Args: { "p_status"?: Database["public"]['Enums']["request_status"] }; Returns: {
              "avatar_url": string,"created_at": string,"email": string,"full_name": string,"id": string,"note": string,"org_name": string,"reviewed_at": string,"status": Database["public"]['Enums']["request_status"],"user_id": string
            }[]
                           },
"admin_platform_stats":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_unpublish_event":
{ Args: { "p_event_id": string }; Returns: {
              "banner_path": string | null,
"cancel_notified_at": string | null,
"cancelled_at": string | null,
"category": string,
"city": string,
"created_at": string,
"description": string,
"first_sale_at": string | null,
"fts": unknown,
"host_name": string,
"id": string,
"organizer_id": string,
"published_at": string | null,
"starts_at": string,
"status": Database["public"]['Enums']["event_status"],
"title": string,
"updated_at": string,
"venue": string
            }
                          SetofOptions: {
        from: "*"
        to: "events"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_event":
{ Args: { "p_event_id": string,"p_reason"?: string }; Returns: Json
                           },
"check_in":
{ Args: { "p_code": string,"p_event_id": string }; Returns: Json
                           },
"confirm_booking":
{ Args: { "p_amount_paise"?: number,"p_booking_id"?: string,"p_razorpay_order_id"?: string,"p_razorpay_payment_id"?: string }; Returns: string
                           },
"create_pending_booking":
{ Args: { "p_event_id": string }; Returns: {
              "amount_paise": number,
"confirmed_at": string | null,
"created_at": string,
"currency": string,
"email_sent_at": string | null,
"event_id": string,
"expires_at": string,
"id": string,
"payment_provider": string,
"razorpay_order_id": string | null,
"razorpay_payment_id": string | null,
"reminder_sent_at": string | null,
"seat_ids": (string)[],
"status": Database["public"]['Enums']["booking_status"],
"updated_at": string,
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "bookings"
        isOneToOne: true
        isSetofReturn: false
      } },
"event_reviews":
{ Args: { "p_event_id": string }; Returns: {
              "author": string,"avatar_url": string,"body": string,"created_at": string,"id": string,"mine": boolean,"rating": number
            }[]
                           },
"event_stats":
{ Args: { "p_event_id": string }; Returns: Json
                           },
"hold_seats":
{ Args: { "p_event_id": string,"p_seat_ids": (string)[] }; Returns: string
                           },
"my_holds":
{ Args: { "p_event_id": string }; Returns: {
              "held_until": string,"seat_id": string
            }[]
                           },
"release_expired_holds":
{ Args: Record<PropertyKey, never>; Returns: number
                           },
"release_my_holds":
{ Args: { "p_event_id": string }; Returns: number
                           },
"request_organizer":
{ Args: { "p_note"?: string,"p_org_name": string }; Returns: {
              "created_at": string,
"id": string,
"note": string | null,
"org_name": string,
"reviewed_at": string | null,
"reviewed_by": string | null,
"status": Database["public"]['Enums']["request_status"],
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "organizer_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"review_organizer_request":
{ Args: { "p_approve": boolean,"p_request_id": string }; Returns: {
              "created_at": string,
"id": string,
"note": string | null,
"org_name": string,
"reviewed_at": string | null,
"reviewed_by": string | null,
"status": Database["public"]['Enums']["request_status"],
"user_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "organizer_requests"
        isOneToOne: true
        isSetofReturn: false
      } },
"save_seat_map":
{ Args: { "p_event_id": string,"p_rows": Json,"p_tiers": Json }; Returns: Json
                           }
          }
          Enums: {
            "booking_status": "pending"|"confirmed"|"expired"|"cancelled"|"refund_pending"|"refunded","event_status": "draft"|"published"|"cancelled","request_status": "pending"|"approved"|"rejected","seat_status": "available"|"held"|"booked","user_role": "attendee"|"organizer"|"admin"
          }
          CompositeTypes: {
            [_ in never]: never
          }
        }
}

type DatabaseWithoutInternals = Omit<Database, '__InternalSupabase'>

type DefaultSchema = DatabaseWithoutInternals[Extract<keyof Database, "public">]

export type Tables<
  DefaultSchemaTableNameOrOptions extends
    | keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
        DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? (DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"] &
      DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Views"])[TableName] extends {
      Row: infer R
    }
    ? R
    : never
  : DefaultSchemaTableNameOrOptions extends keyof (DefaultSchema["Tables"] & DefaultSchema["Views"])
  ? (DefaultSchema["Tables"] & DefaultSchema["Views"])[DefaultSchemaTableNameOrOptions] extends {
      Row: infer R
    }
    ? R
    : never
  : never

export type TablesInsert<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Insert: infer I
    }
    ? I
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Insert: infer I
    }
    ? I
    : never
  : never

export type TablesUpdate<
  DefaultSchemaTableNameOrOptions extends
    | keyof DefaultSchema["Tables"]
    | { schema: keyof DatabaseWithoutInternals },
  TableName extends DefaultSchemaTableNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"]
    : never = never
> = DefaultSchemaTableNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaTableNameOrOptions["schema"]]["Tables"][TableName] extends {
      Update: infer U
    }
    ? U
    : never
  : DefaultSchemaTableNameOrOptions extends keyof DefaultSchema["Tables"]
  ? DefaultSchema["Tables"][DefaultSchemaTableNameOrOptions] extends {
      Update: infer U
    }
    ? U
    : never
  : never

export type Enums<
  DefaultSchemaEnumNameOrOptions extends
    | keyof DefaultSchema["Enums"]
    | { schema: keyof DatabaseWithoutInternals },
  EnumName extends DefaultSchemaEnumNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"]
    : never = never
> = DefaultSchemaEnumNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[DefaultSchemaEnumNameOrOptions["schema"]]["Enums"][EnumName]
  : DefaultSchemaEnumNameOrOptions extends keyof DefaultSchema["Enums"]
  ? DefaultSchema["Enums"][DefaultSchemaEnumNameOrOptions]
  : never

export type CompositeTypes<
  PublicCompositeTypeNameOrOptions extends
    | keyof DefaultSchema["CompositeTypes"]
    | { schema: keyof DatabaseWithoutInternals },
  CompositeTypeName extends PublicCompositeTypeNameOrOptions extends {
    schema: keyof DatabaseWithoutInternals
  }
    ? keyof DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"]
    : never = never
> = PublicCompositeTypeNameOrOptions extends { schema: keyof DatabaseWithoutInternals }
  ? DatabaseWithoutInternals[PublicCompositeTypeNameOrOptions["schema"]]["CompositeTypes"][CompositeTypeName]
  : PublicCompositeTypeNameOrOptions extends keyof DefaultSchema["CompositeTypes"]
  ? DefaultSchema["CompositeTypes"][PublicCompositeTypeNameOrOptions]
  : never

export const Constants = {
  "graphql_public": {
          Enums: {
            
          }
        },"public": {
          Enums: {
            "booking_status": ["pending", "confirmed", "expired", "cancelled", "refund_pending", "refunded"],"event_status": ["draft", "published", "cancelled"],"request_status": ["pending", "approved", "rejected"],"seat_status": ["available", "held", "booked"],"user_role": ["attendee", "organizer", "admin"]
          }
        }
} as const
