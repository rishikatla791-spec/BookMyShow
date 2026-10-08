-- Test payments: when Razorpay keys are not configured and the DEMO_PAYMENTS function secret is
-- 'on', create-order opens a built-in test checkout instead of Razorpay. The price still comes from
-- create_pending_booking() and the confirmation still goes through confirm_booking() from an Edge
-- Function; only the card step is simulated. Bookings record which provider settled them.

alter table public.bookings
  add column payment_provider text not null default 'razorpay'
  check (payment_provider in ('razorpay', 'demo', 'free'));

comment on column public.bookings.payment_provider is
  'razorpay = Razorpay (test mode); demo = built-in test checkout, no money moves; free = ₹0 booking';
