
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
            "commission_invoices": {
                  Row: {
                    "amount": number,"created_at": string,"failure_reason": string | null,"id": string,"period_end": string,"period_start": string,"settled_at": string | null,"status": Database["public"]['Enums']["commission_invoice_status"],"stripe_payment_intent_id": string | null,"venue_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"created_at"?: string,"failure_reason"?: string | null,"id"?: string,"period_end": string,"period_start": string,"settled_at"?: string | null,"status"?: Database["public"]['Enums']["commission_invoice_status"],"stripe_payment_intent_id"?: string | null,"venue_id": string
                  }
                  Update: {
                    "amount"?: number,"created_at"?: string,"failure_reason"?: string | null,"id"?: string,"period_end"?: string,"period_start"?: string,"settled_at"?: string | null,"status"?: Database["public"]['Enums']["commission_invoice_status"],"stripe_payment_intent_id"?: string | null,"venue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "commission_invoices_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"commission_ledger": {
                  Row: {
                    "amount": number,"balance_after": number,"created_at": string,"entry_type": Database["public"]['Enums']["commission_entry_type"],"id": number,"invoice_id": string | null,"transaction_id": string | null,"venue_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "amount": number,"balance_after": number,"created_at"?: string,"entry_type": Database["public"]['Enums']["commission_entry_type"],"id"?: never,"invoice_id"?: string | null,"transaction_id"?: string | null,"venue_id": string
                  }
                  Update: {
                    "amount"?: number,"balance_after"?: number,"created_at"?: string,"entry_type"?: Database["public"]['Enums']["commission_entry_type"],"id"?: never,"invoice_id"?: string | null,"transaction_id"?: string | null,"venue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "commission_ledger_invoice_id_fkey"
      columns: ["invoice_id"]
isOneToOne: false
      referencedRelation: "commission_invoices"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "commission_ledger_transaction_id_fkey"
      columns: ["transaction_id"]
isOneToOne: false
      referencedRelation: "transactions"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "commission_ledger_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"customer_payment_profiles": {
                  Row: {
                    "created_at": string,"stripe_customer_id": string,"user_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"stripe_customer_id": string,"user_id": string
                  }
                  Update: {
                    "created_at"?: string,"stripe_customer_id"?: string,"user_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "customer_payment_profiles_user_id_fkey"
      columns: ["user_id"]
isOneToOne: true
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                },"floor_fixtures": {
                  Row: {
                    "created_at": string,"height": number,"id": string,"kind": Database["public"]['Enums']["floor_fixture_kind"],"pos_x": number,"pos_y": number,"rotation": number,"venue_id": string,"width": number,"zone": Database["public"]['Enums']["table_zone"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"height": number,"id"?: string,"kind": Database["public"]['Enums']["floor_fixture_kind"],"pos_x": number,"pos_y": number,"rotation"?: number,"venue_id": string,"width": number,"zone"?: Database["public"]['Enums']["table_zone"]
                  }
                  Update: {
                    "created_at"?: string,"height"?: number,"id"?: string,"kind"?: Database["public"]['Enums']["floor_fixture_kind"],"pos_x"?: number,"pos_y"?: number,"rotation"?: number,"venue_id"?: string,"width"?: number,"zone"?: Database["public"]['Enums']["table_zone"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "floor_fixtures_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"floor_tables": {
                  Row: {
                    "capacity": number,"created_at": string,"height": number,"id": string,"is_active": boolean,"pos_x": number,"pos_y": number,"rotation": number,"shape": Database["public"]['Enums']["table_shape"],"table_number": string,"venue_id": string,"width": number,"zone": Database["public"]['Enums']["table_zone"]
                  }
                  ComputedFields: never
                  Insert: {
                    "capacity": number,"created_at"?: string,"height"?: number,"id"?: string,"is_active"?: boolean,"pos_x": number,"pos_y": number,"rotation"?: number,"shape"?: Database["public"]['Enums']["table_shape"],"table_number": string,"venue_id": string,"width"?: number,"zone"?: Database["public"]['Enums']["table_zone"]
                  }
                  Update: {
                    "capacity"?: number,"created_at"?: string,"height"?: number,"id"?: string,"is_active"?: boolean,"pos_x"?: number,"pos_y"?: number,"rotation"?: number,"shape"?: Database["public"]['Enums']["table_shape"],"table_number"?: string,"venue_id"?: string,"width"?: number,"zone"?: Database["public"]['Enums']["table_zone"]
                  }
                  Relationships: [
                    {
      foreignKeyName: "floor_tables_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"platform_settings": {
                  Row: {
                    "anomaly_low_bill_ratio": number,"anomaly_min_bookings": number,"anomaly_no_show_rate": number,"default_commission_bps": number,"id": boolean,"no_show_grace_minutes": number,"processing_fee_bps": number,"processing_fee_fixed": number,"updated_at": string
                  }
                  ComputedFields: never
                  Insert: {
                    "anomaly_low_bill_ratio"?: number,"anomaly_min_bookings"?: number,"anomaly_no_show_rate"?: number,"default_commission_bps"?: number,"id"?: boolean,"no_show_grace_minutes"?: number,"processing_fee_bps"?: number,"processing_fee_fixed"?: number,"updated_at"?: string
                  }
                  Update: {
                    "anomaly_low_bill_ratio"?: number,"anomaly_min_bookings"?: number,"anomaly_no_show_rate"?: number,"default_commission_bps"?: number,"id"?: boolean,"no_show_grace_minutes"?: number,"processing_fee_bps"?: number,"processing_fee_fixed"?: number,"updated_at"?: string
                  }
                  Relationships: [
                    
                  ]
                },"reservations": {
                  Row: {
                    "completed_at": string | null,"created_at": string,"customer_id": string | null,"customer_responded_at": string | null,"customer_verified_visit": boolean | null,"end_time": string,"feedback_comment": string | null,"feedback_rating": number | null,"guest_name": string | null,"guest_phone": string | null,"id": string,"is_walk_in": boolean,"notes": string | null,"party_size": number,"reservation_time": string,"seated_at": string | null,"status": Database["public"]['Enums']["reservation_status"],"table_id": string,"venue_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "completed_at"?: string | null,"created_at"?: string,"customer_id"?: string | null,"customer_responded_at"?: string | null,"customer_verified_visit"?: boolean | null,"end_time": string,"feedback_comment"?: string | null,"feedback_rating"?: number | null,"guest_name"?: string | null,"guest_phone"?: string | null,"id"?: string,"is_walk_in"?: boolean,"notes"?: string | null,"party_size": number,"reservation_time": string,"seated_at"?: string | null,"status"?: Database["public"]['Enums']["reservation_status"],"table_id": string,"venue_id": string
                  }
                  Update: {
                    "completed_at"?: string | null,"created_at"?: string,"customer_id"?: string | null,"customer_responded_at"?: string | null,"customer_verified_visit"?: boolean | null,"end_time"?: string,"feedback_comment"?: string | null,"feedback_rating"?: number | null,"guest_name"?: string | null,"guest_phone"?: string | null,"id"?: string,"is_walk_in"?: boolean,"notes"?: string | null,"party_size"?: number,"reservation_time"?: string,"seated_at"?: string | null,"status"?: Database["public"]['Enums']["reservation_status"],"table_id"?: string,"venue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "reservations_customer_id_fkey"
      columns: ["customer_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reservations_table_id_fkey"
      columns: ["table_id"]
isOneToOne: false
      referencedRelation: "floor_tables"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "reservations_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"stripe_events": {
                  Row: {
                    "id": string,"received_at": string,"type": string
                  }
                  ComputedFields: never
                  Insert: {
                    "id": string,"received_at"?: string,"type": string
                  }
                  Update: {
                    "id"?: string,"received_at"?: string,"type"?: string
                  }
                  Relationships: [
                    
                  ]
                },"transactions": {
                  Row: {
                    "bill_amount": number,"created_at": string,"failure_reason": string | null,"id": string,"netted_cash_fee": number,"paid_at": string | null,"pay_token": string | null,"payment_method": Database["public"]['Enums']["payment_method"],"platform_fee_2_percent": number,"processing_fee_passthrough": number,"reservation_id": string,"status": Database["public"]['Enums']["transaction_status"],"stripe_payment_intent_id": string | null,"terminal_reader_id": string | null,"updated_at": string,"venue_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "bill_amount": number,"created_at"?: string,"failure_reason"?: string | null,"id"?: string,"netted_cash_fee"?: number,"paid_at"?: string | null,"pay_token"?: string | null,"payment_method": Database["public"]['Enums']["payment_method"],"platform_fee_2_percent": number,"processing_fee_passthrough"?: number,"reservation_id": string,"status": Database["public"]['Enums']["transaction_status"],"stripe_payment_intent_id"?: string | null,"terminal_reader_id"?: string | null,"updated_at"?: string,"venue_id": string
                  }
                  Update: {
                    "bill_amount"?: number,"created_at"?: string,"failure_reason"?: string | null,"id"?: string,"netted_cash_fee"?: number,"paid_at"?: string | null,"pay_token"?: string | null,"payment_method"?: Database["public"]['Enums']["payment_method"],"platform_fee_2_percent"?: number,"processing_fee_passthrough"?: number,"reservation_id"?: string,"status"?: Database["public"]['Enums']["transaction_status"],"stripe_payment_intent_id"?: string | null,"terminal_reader_id"?: string | null,"updated_at"?: string,"venue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "transactions_reservation_id_fkey"
      columns: ["reservation_id"]
isOneToOne: false
      referencedRelation: "reservations"
      referencedColumns: ["id"]
    },{
      foreignKeyName: "transactions_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"users": {
                  Row: {
                    "created_at": string,"email": string,"id": string,"name": string,"no_show_count": number,"phone": string | null,"role": Database["public"]['Enums']["user_role"]
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"email": string,"id": string,"name"?: string,"no_show_count"?: number,"phone"?: string | null,"role"?: Database["public"]['Enums']["user_role"]
                  }
                  Update: {
                    "created_at"?: string,"email"?: string,"id"?: string,"name"?: string,"no_show_count"?: number,"phone"?: string | null,"role"?: Database["public"]['Enums']["user_role"]
                  }
                  Relationships: [
                    
                  ]
                },"venue_payment_settings": {
                  Row: {
                    "billing_payment_method_id": string | null,"billing_payment_method_label": string | null,"billing_payment_method_type": string | null,"stripe_customer_id": string | null,"stripe_terminal_location_id": string | null,"updated_at": string,"venue_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "billing_payment_method_id"?: string | null,"billing_payment_method_label"?: string | null,"billing_payment_method_type"?: string | null,"stripe_customer_id"?: string | null,"stripe_terminal_location_id"?: string | null,"updated_at"?: string,"venue_id": string
                  }
                  Update: {
                    "billing_payment_method_id"?: string | null,"billing_payment_method_label"?: string | null,"billing_payment_method_type"?: string | null,"stripe_customer_id"?: string | null,"stripe_terminal_location_id"?: string | null,"updated_at"?: string,"venue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "venue_payment_settings_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: true
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"venue_terminal_readers": {
                  Row: {
                    "created_at": string,"id": string,"is_simulated": boolean,"label": string,"stripe_reader_id": string,"venue_id": string
                  }
                  ComputedFields: never
                  Insert: {
                    "created_at"?: string,"id"?: string,"is_simulated"?: boolean,"label": string,"stripe_reader_id": string,"venue_id": string
                  }
                  Update: {
                    "created_at"?: string,"id"?: string,"is_simulated"?: boolean,"label"?: string,"stripe_reader_id"?: string,"venue_id"?: string
                  }
                  Relationships: [
                    {
      foreignKeyName: "venue_terminal_readers_venue_id_fkey"
      columns: ["venue_id"]
isOneToOne: false
      referencedRelation: "venues"
      referencedColumns: ["id"]
    }
                  ]
                },"venues": {
                  Row: {
                    "address": string,"category": string,"city": string,"closes_at": string,"commission_bps": number,"country": string,"cover_image_url": string | null,"created_at": string,"description": string,"id": string,"is_active": boolean,"name": string,"opens_at": string,"owner_id": string,"reservation_duration_minutes": number,"staff_login_code": string,"stripe_account_id": string | null,"stripe_onboarding_complete": boolean,"timezone": string,"unpaid_cash_commission": number
                  }
                  ComputedFields: never
                  Insert: {
                    "address": string,"category": string,"city": string,"closes_at"?: string,"commission_bps"?: number,"country"?: string,"cover_image_url"?: string | null,"created_at"?: string,"description"?: string,"id"?: string,"is_active"?: boolean,"name": string,"opens_at"?: string,"owner_id": string,"reservation_duration_minutes"?: number,"staff_login_code"?: string,"stripe_account_id"?: string | null,"stripe_onboarding_complete"?: boolean,"timezone"?: string,"unpaid_cash_commission"?: number
                  }
                  Update: {
                    "address"?: string,"category"?: string,"city"?: string,"closes_at"?: string,"commission_bps"?: number,"country"?: string,"cover_image_url"?: string | null,"created_at"?: string,"description"?: string,"id"?: string,"is_active"?: boolean,"name"?: string,"opens_at"?: string,"owner_id"?: string,"reservation_duration_minutes"?: number,"staff_login_code"?: string,"stripe_account_id"?: string | null,"stripe_onboarding_complete"?: boolean,"timezone"?: string,"unpaid_cash_commission"?: number
                  }
                  Relationships: [
                    {
      foreignKeyName: "venues_owner_id_fkey"
      columns: ["owner_id"]
isOneToOne: false
      referencedRelation: "users"
      referencedColumns: ["id"]
    }
                  ]
                }
          }
          Views: {
            [_ in never]: never
          }
          Functions: {
            "admin_overview":
{ Args: Record<PropertyKey, never>; Returns: Json
                           },
"admin_regenerate_staff_code":
{ Args: { "p_venue_id": string }; Returns: string
                           },
"admin_delete_venue":
{ Args: { "p_venue_id": string }; Returns: undefined
                           },
"admin_set_venue_active":
{ Args: { "p_is_active": boolean,"p_venue_id": string }; Returns: undefined
                           },
"admin_staff_login_codes":
{ Args: Record<PropertyKey, never>; Returns: {
              "staff_login_code": string,"venue_id": string
            }[]
                           },
"admin_venue_stats":
{ Args: Record<PropertyKey, never>; Returns: {
              "app_bookings": number,"average_bill": number,"cash_gmv": number,"category": string,"city": string,"commission_earned": number,"completed": number,"created_at": string,"disputed_no_shows": number,"flag_disputed_no_shows": boolean,"flag_high_no_show_rate": boolean,"flag_low_average_bill": boolean,"gmv": number,"is_active": boolean,"name": string,"no_show_rate": number,"no_shows": number,"owner_email": string,"owner_name": string,"paid_bills": number,"platform_median_bill": number,"stripe_account_id": string,"stripe_onboarding_complete": boolean,"unpaid_cash_commission": number,"venue_id": string,"walk_ins": number
            }[]
                           },
"book_table":
{ Args: { "p_date": string,"p_guest_name"?: string,"p_guest_phone"?: string,"p_notes"?: string,"p_party_size": number,"p_table_id": string,"p_time": string }; Returns: {
              "completed_at": string | null,
"created_at": string,
"customer_id": string | null,
"customer_responded_at": string | null,
"customer_verified_visit": boolean | null,
"end_time": string,
"feedback_comment": string | null,
"feedback_rating": number | null,
"guest_name": string | null,"guest_phone": string | null,
"id": string,
"is_walk_in": boolean,
"notes": string | null,
"party_size": number,
"reservation_time": string,
"seated_at": string | null,
"status": Database["public"]['Enums']["reservation_status"],
"table_id": string,
"venue_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "reservations"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_payment_request":
{ Args: { "p_actor_id": string,"p_transaction_id": string }; Returns: {
              "bill_amount": number,
"created_at": string,
"failure_reason": string | null,
"id": string,
"netted_cash_fee": number,
"paid_at": string | null,
"pay_token": string | null,
"payment_method": Database["public"]['Enums']["payment_method"],
"platform_fee_2_percent": number,
"processing_fee_passthrough": number,
"reservation_id": string,
"status": Database["public"]['Enums']["transaction_status"],
"stripe_payment_intent_id": string | null,
"terminal_reader_id": string | null,
"updated_at": string,
"venue_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "transactions"
        isOneToOne: true
        isSetofReturn: false
      } },
"cancel_reservation":
{ Args: { "p_reservation_id": string }; Returns: {
              "completed_at": string | null,
"created_at": string,
"customer_id": string | null,
"customer_responded_at": string | null,
"customer_verified_visit": boolean | null,
"end_time": string,
"feedback_comment": string | null,
"feedback_rating": number | null,
"guest_name": string | null,"guest_phone": string | null,
"id": string,
"is_walk_in": boolean,
"notes": string | null,
"party_size": number,
"reservation_time": string,
"seated_at": string | null,
"status": Database["public"]['Enums']["reservation_status"],
"table_id": string,
"venue_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "reservations"
        isOneToOne: true
        isSetofReturn: false
      } },
"checkout_cash":
{ Args: { "p_bill_amount": number,"p_reservation_id": string }; Returns: {
              "bill_amount": number,
"created_at": string,
"failure_reason": string | null,
"id": string,
"netted_cash_fee": number,
"paid_at": string | null,
"pay_token": string | null,
"payment_method": Database["public"]['Enums']["payment_method"],
"platform_fee_2_percent": number,
"processing_fee_passthrough": number,
"reservation_id": string,
"status": Database["public"]['Enums']["transaction_status"],
"stripe_payment_intent_id": string | null,
"terminal_reader_id": string | null,
"updated_at": string,
"venue_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "transactions"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_commission_invoice":
{ Args: { "p_period_end": string,"p_period_start": string,"p_venue_id": string }; Returns: {
              "amount": number,
"created_at": string,
"failure_reason": string | null,
"id": string,
"period_end": string,
"period_start": string,
"settled_at": string | null,
"status": Database["public"]['Enums']["commission_invoice_status"],
"stripe_payment_intent_id": string | null,
"venue_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "commission_invoices"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_payment_request":
{ Args: { "p_actor_id": string,"p_bill_amount": number,"p_method": Database["public"]['Enums']["payment_method"],"p_reservation_id": string }; Returns: {
              "bill_amount": number,
"created_at": string,
"failure_reason": string | null,
"id": string,
"netted_cash_fee": number,
"paid_at": string | null,
"pay_token": string | null,
"payment_method": Database["public"]['Enums']["payment_method"],
"platform_fee_2_percent": number,
"processing_fee_passthrough": number,
"reservation_id": string,
"status": Database["public"]['Enums']["transaction_status"],
"stripe_payment_intent_id": string | null,
"terminal_reader_id": string | null,
"updated_at": string,
"venue_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "transactions"
        isOneToOne: true
        isSetofReturn: false
      } },
"create_walk_in":
{ Args: { "p_guest_name"?: string,"p_party_size": number,"p_table_id": string }; Returns: {
              "completed_at": string | null,
"created_at": string,
"customer_id": string | null,
"customer_responded_at": string | null,
"customer_verified_visit": boolean | null,
"end_time": string,
"feedback_comment": string | null,
"feedback_rating": number | null,
"guest_name": string | null,"guest_phone": string | null,
"id": string,
"is_walk_in": boolean,
"notes": string | null,
"party_size": number,
"reservation_time": string,
"seated_at": string | null,
"status": Database["public"]['Enums']["reservation_status"],
"table_id": string,
"venue_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "reservations"
        isOneToOne: true
        isSetofReturn: false
      } },
"fail_payment":
{ Args: { "p_reason": string,"p_transaction_id": string }; Returns: undefined
                           },
"finalize_payment":
{ Args: { "p_transaction_id": string }; Returns: {
              "bill_amount": number,
"created_at": string,
"failure_reason": string | null,
"id": string,
"netted_cash_fee": number,
"paid_at": string | null,
"pay_token": string | null,
"payment_method": Database["public"]['Enums']["payment_method"],
"platform_fee_2_percent": number,
"processing_fee_passthrough": number,
"reservation_id": string,
"status": Database["public"]['Enums']["transaction_status"],
"stripe_payment_intent_id": string | null,
"terminal_reader_id": string | null,
"updated_at": string,
"venue_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "transactions"
        isOneToOne: true
        isSetofReturn: false
      } },
"guest_bill":
{ Args: { "p_token": string }; Returns: {
              "bill_amount": number,"status": Database["public"]['Enums']["transaction_status"],"table_number": string,"venue_name": string
            }[]
                           },
"get_my_bills":
{ Args: Record<PropertyKey, never>; Returns: {
              "bill_amount": number,"created_at": string,"failure_reason": string,"paid_at": string,"payment_method": Database["public"]['Enums']["payment_method"],"reservation_id": string,"status": Database["public"]['Enums']["transaction_status"],"transaction_id": string
            }[]
                           },
"get_table_availability":
{ Args: { "p_date": string,"p_time": string,"p_venue_id": string }; Returns: {
              "status": string,"table_id": string
            }[]
                           },
"get_venue_account":
{ Args: { "p_venue_id": string }; Returns: {
              "billing_payment_method_label": string,"billing_payment_method_type": string,"commission_bps": number,"earmarked_cash_commission": number,"processing_fee_bps": number,"processing_fee_fixed": number,"stripe_account_id": string,"stripe_onboarding_complete": boolean,"unpaid_cash_commission": number,"venue_id": string
            }[]
                           },
"mark_no_show":
{ Args: { "p_reservation_id": string }; Returns: {
              "completed_at": string | null,
"created_at": string,
"customer_id": string | null,
"customer_responded_at": string | null,
"customer_verified_visit": boolean | null,
"end_time": string,
"feedback_comment": string | null,
"feedback_rating": number | null,
"guest_name": string | null,"guest_phone": string | null,
"id": string,
"is_walk_in": boolean,
"notes": string | null,
"party_size": number,
"reservation_time": string,
"seated_at": string | null,
"status": Database["public"]['Enums']["reservation_status"],
"table_id": string,
"venue_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "reservations"
        isOneToOne: true
        isSetofReturn: false
      } },
"mark_payment_processing":
{ Args: { "p_transaction_id": string }; Returns: undefined
                           },
"merchant_financials":
{ Args: { "p_from": string,"p_to": string,"p_venue_id": string }; Returns: Json
                           },
"search_venues":
{ Args: { "p_category"?: string,"p_city"?: string,"p_date": string,"p_party_size"?: number,"p_query"?: string,"p_time": string }; Returns: {
              "accepts_in_app_payment": boolean,"address": string,"available_tables": number,"category": string,"city": string,"closes_at": string,"cover_image_url": string,"description": string,"id": string,"is_open_at_time": boolean,"name": string,"opens_at": string,"timezone": string,"total_tables": number
            }[]
                           },
"seat_reservation":
{ Args: { "p_reservation_id": string }; Returns: {
              "completed_at": string | null,
"created_at": string,
"customer_id": string | null,
"customer_responded_at": string | null,
"customer_verified_visit": boolean | null,
"end_time": string,
"feedback_comment": string | null,
"feedback_rating": number | null,
"guest_name": string | null,"guest_phone": string | null,
"id": string,
"is_walk_in": boolean,
"notes": string | null,
"party_size": number,
"reservation_time": string,
"seated_at": string | null,
"status": Database["public"]['Enums']["reservation_status"],
"table_id": string,
"venue_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "reservations"
        isOneToOne: true
        isSetofReturn: false
      } },
"settle_commission_invoice":
{ Args: { "p_invoice_id": string,"p_paid": boolean,"p_reason"?: string }; Returns: {
              "amount": number,
"created_at": string,
"failure_reason": string | null,
"id": string,
"period_end": string,
"period_start": string,
"settled_at": string | null,
"status": Database["public"]['Enums']["commission_invoice_status"],
"stripe_payment_intent_id": string | null,
"venue_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "commission_invoices"
        isOneToOne: true
        isSetofReturn: false
      } },
"submit_visit_feedback":
{ Args: { "p_attended": boolean,"p_comment"?: string,"p_rating"?: number,"p_reservation_id": string }; Returns: {
              "completed_at": string | null,
"created_at": string,
"customer_id": string | null,
"customer_responded_at": string | null,
"customer_verified_visit": boolean | null,
"end_time": string,
"feedback_comment": string | null,
"feedback_rating": number | null,
"guest_name": string | null,"guest_phone": string | null,
"id": string,
"is_walk_in": boolean,
"notes": string | null,
"party_size": number,
"reservation_time": string,
"seated_at": string | null,
"status": Database["public"]['Enums']["reservation_status"],
"table_id": string,
"venue_id": string
            }
                          SetofOptions: {
        from: "*"
        to: "reservations"
        isOneToOne: true
        isSetofReturn: false
      } }
          }
          Enums: {
            "commission_entry_type": "cash_commission_accrued"|"netted_from_digital_payment"|"monthly_billing_collected","commission_invoice_status": "processing"|"paid"|"failed","payment_method": "in_app"|"tap_to_pay"|"cash","floor_fixture_kind": "tv"|"bar"|"entrance"|"restroom","reservation_status": "confirmed"|"seated"|"completed"|"no_show"|"cancelled","table_shape": "round"|"square"|"rectangle","table_zone": "indoor"|"outdoor","transaction_status": "requested"|"processing"|"paid"|"failed"|"cancelled","user_role": "customer"|"merchant"|"super_admin"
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
            "commission_entry_type": ["cash_commission_accrued", "netted_from_digital_payment", "monthly_billing_collected"],"commission_invoice_status": ["processing", "paid", "failed"],"floor_fixture_kind": ["tv", "bar", "entrance", "restroom"],"payment_method": ["in_app", "tap_to_pay", "cash"],"reservation_status": ["confirmed", "seated", "completed", "no_show", "cancelled"],"table_shape": ["round", "square", "rectangle"],"table_zone": ["indoor", "outdoor"],"transaction_status": ["requested", "processing", "paid", "failed", "cancelled"],"user_role": ["customer", "merchant", "super_admin"]
          }
        }
} as const
