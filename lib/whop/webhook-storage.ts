/** Postgres contracts for the Whop event journal (migration 0039). */
export type WhopEventJob = {
  event_id: string;
  event_type: string;
  membership_id: string;
  tenant_id: string;
  account_ref: string;
  receipt_ref: string;
};

export type WhopRecordEventRpc = {
  Args: {
    p_environment: string; p_seller_id: string; p_variant_id: string; p_event_id: string; p_type: string;
    p_ref: string | null; p_membership: string | null; p_payment: string | null; p_configuration: string | null;
    p_email: string | null; p_initial: boolean; p_ignored: string | null;
  };
  Returns: string;
};

export type WhopClaimEventRpc = {
  Args: { p_environment: string; p_seller_id: string; p_variant_id: string; p_token: string; p_membership?: string | null };
  Returns: WhopEventJob[];
};

export type WhopFinishEventRpc = {
  Args: { p_environment: string; p_event_id: string; p_token: string; p_decision: string; p_restore_ids?: string[] };
  Returns: string;
};
