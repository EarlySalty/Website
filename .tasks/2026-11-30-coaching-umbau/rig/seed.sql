BEGIN;

DELETE FROM coaching.suggestion_log WHERE bot_request_id BETWEEN 9001 AND 9099;
DELETE FROM coaching.request_opt_outs WHERE bot_request_id BETWEEN 9001 AND 9099;
DELETE FROM coaching.session_notes WHERE id LIKE 'rig-%' OR coachee_id LIKE 'rig-%';
DELETE FROM coaching.milestones WHERE goal_id IN (SELECT id FROM coaching.goals WHERE coachee_id LIKE 'rig-%');
DELETE FROM coaching.goals WHERE coachee_id LIKE 'rig-%';
DELETE FROM coaching.appointments WHERE coachee_id LIKE 'rig-%';
DELETE FROM coaching.sessions WHERE id LIKE 'rig-%';
DELETE FROM coaching.requests WHERE request_uid LIKE 'rig-%' OR discord_user_id BETWEEN 900000000000000000 AND 900000000000000999;
DELETE FROM coaching.coachees WHERE id LIKE 'rig-%' OR discord_user_id BETWEEN 900000000000000000 AND 900000000000000999;
DELETE FROM coaching.coaches WHERE id LIKE 'rig-%';
DELETE FROM core.steam_links WHERE discord_id BETWEEN 900000000000000000 AND 900000000000000999;
DELETE FROM core.users WHERE discord_id BETWEEN 900000000000000000 AND 900000000000000999;
DELETE FROM core.meta_users WHERE id BETWEEN 900000000000000000 AND 900000000000000999 OR id = 662995601738170389;

INSERT INTO core.meta_users (id, username, display_name, role) VALUES
  (900000000000000001, 'rig_coach_voll', 'Coach Voll', 'user'),
  (900000000000000002, 'rig_coach_leer', 'Coach Leer', 'user'),
  (900000000000000003, 'rig_coach_urlaub', 'Coach Urlaub', 'user'),
  (900000000000000101, 'rig_spieler_eins', 'Spieler Eins', 'user'),
  (900000000000000102, 'rig_spieler_zwei', 'Spieler Zwei', 'user'),
  (662995601738170389, 'rig_owner', 'Owner', 'user');

INSERT INTO coaching.coaches (id, discord_user_id, discord_username, display_name, bio, status,
    main_heroes, wanted_heroes, rank_min, rank_max, coach_experience, time_keys,
    vacation_from, vacation_until, created_at, updated_at) VALUES
  ('rig-coach-voll', 900000000000000001, 'rig_coach_voll', 'Coach Voll',
   'Testcoach mit vollständigem Profil. Schwerpunkt Laning und Build-Entscheidungen.', 'active',
   ARRAY['Haze', 'Abrams'], ARRAY['Haze', 'Abrams', 'Bebop'], 'Initiate', 'Oracle', 'erfahren',
   ARRAY['werktags_abend', 'wochenende_abend'], NULL, NULL, now() - interval '90 days', now() - interval '2 days'),
  ('rig-coach-leer', 900000000000000002, 'rig_coach_leer', 'Coach Leer', NULL, 'active',
   '{}', '{}', NULL, NULL, NULL, '{}', NULL, NULL, now() - interval '20 days', now() - interval '20 days'),
  ('rig-coach-urlaub', 900000000000000003, 'rig_coach_urlaub', 'Coach Urlaub',
   'Testcoach, gerade im Urlaub.', 'active',
   ARRAY['Seven'], ARRAY['Seven', 'Dynamo'], 'Seeker', 'Phantom', 'einige',
   ARRAY['flexibel'], current_date - 2, current_date + 10, now() - interval '60 days', now() - interval '3 days');

INSERT INTO coaching.coachees (id, discord_user_id, discord_username, display_name, rank, created_at, updated_at) VALUES
  ('rig-coachee-1', 900000000000000101, 'rig_spieler_eins', 'Spieler Eins', 'Ritualist', now() - interval '40 days', now() - interval '5 days'),
  ('rig-coachee-2', 900000000000000102, 'rig_spieler_zwei', 'Spieler Zwei', 'Seeker', now() - interval '30 days', now() - interval '1 day');

INSERT INTO coaching.requests (request_uid, bot_request_id, discord_user_id, discord_username, rank, subrank, hero,
    current_problems, status, created_at, updated_at, assigned_coach_id, assigned_coach_username, preferred_coach_id,
    coachee_id, experience_key, time_keys, thread_id, claimed_at, first_claimed_at, deadline_start_at, is_legacy,
    card_channel_id, card_message_id) VALUES
  ('rig-req-9001', 9001, 900000000000000102, 'rig_spieler_zwei', 'Seeker', '3', 'Bebop',
   'Ich verliere fast jede Lane und weiß nicht, wann ich zurück zur Basis soll.', 'analyzed',
   now() - interval '3 days', now() - interval '3 days', NULL, NULL, 'rig-coach-voll', 'rig-coachee-2',
   'neu', ARRAY['werktags_abend', 'flexibel'], '990000000000009001', NULL, NULL, now() - interval '3 days', false, '990000000000000500', '990000000000019001'),
  ('rig-req-9004', 9004, 900000000000000101, 'rig_spieler_eins', 'Ritualist', '2', 'Haze',
   'Teamfights: ich sterbe immer zuerst.', 'analyzed',
   now() - interval '6 hours', now() - interval '6 hours', NULL, NULL, NULL, 'rig-coachee-1',
   'fortgeschritten', ARRAY['wochenende_abend'], NULL, NULL, NULL, now() - interval '6 hours', false, '990000000000000500', '990000000000019004'),
  ('rig-req-9002', 9002, 900000000000000101, 'rig_spieler_eins', 'Ritualist', '2', 'Haze',
   'Farming im Midgame bricht ein.', 'matched',
   now() - interval '8 days', now() - interval '7 days', 'rig-coach-voll', 'rig_coach_voll', NULL, 'rig-coachee-1',
   'fortgeschritten', ARRAY['werktags_abend'], '990000000000009002', now() - interval '7 days', now() - interval '7 days',
   now() - interval '8 days', false, NULL, NULL),
  ('rig-req-9003', 9003, 900000000000000101, 'rig_spieler_eins', 'Mystic', '4', 'Abrams',
   'Build-Entscheidungen gegen Heiler.', 'completed',
   now() - interval '20 days', now() - interval '5 days', 'rig-coach-voll', 'rig_coach_voll', 'rig-coach-voll', 'rig-coachee-1',
   'erfahren', ARRAY['wochenende_abend'], '990000000000009003', now() - interval '19 days', now() - interval '19 days',
   now() - interval '20 days', false, NULL, NULL),
  ('rig-req-9005', 9005, 900000000000000102, 'rig_spieler_zwei', 'Initiate', '5', 'Seven',
   'Altbestand vor dem Umbau.', 'completed',
   now() - interval '120 days', now() - interval '100 days', 'rig-coach-urlaub', 'rig_coach_urlaub', NULL, 'rig-coachee-2',
   NULL, NULL, NULL, now() - interval '119 days', now() - interval '119 days', NULL, true, NULL, NULL);

INSERT INTO coaching.sessions (id, request_uid, bot_request_id, coach_id, discord_user_id, discord_username,
    discord_thread_id, status, started_at, completed_at, created_at, coachee_id) VALUES
  ('rig-session-9003', 'rig-req-9003', 9003, 'rig-coach-voll', 900000000000000101, 'rig_spieler_eins',
   990000000000009003, 'completed', now() - interval '6 days', now() - interval '5 days', now() - interval '19 days', 'rig-coachee-1'),
  ('rig-session-9002', 'rig-req-9002', 9002, '900000000000000001', 900000000000000101, 'rig_spieler_eins',
   990000000000009002, 'active', now() - interval '1 day', NULL, now() - interval '7 days', 'rig-coachee-1'),
  ('rig-session-9005', 'rig-req-9005', 9005, '900000000000000003', 900000000000000102, 'rig_spieler_zwei',
   NULL, 'survey_completed', now() - interval '110 days', now() - interval '100 days', now() - interval '119 days', 'rig-coachee-2'),
  ('rig-session-cancel', NULL, NULL, 'rig-coach-leer', 900000000000000102, 'rig_spieler_zwei',
   NULL, 'cancelled', NULL, NULL, now() - interval '10 days', 'rig-coachee-2'),
  ('rig-session-urlaub-1', NULL, NULL, 'rig-coach-urlaub', 900000000000000101, 'rig_spieler_eins',
   NULL, 'completed', now() - interval '13 days', now() - interval '12 days', now() - interval '14 days', 'rig-coachee-1'),
  ('rig-session-leer-done', NULL, NULL, '900000000000000002', 900000000000000102, 'rig_spieler_zwei',
   NULL, 'completed', now() - interval '3 days', now() - interval '2 days', now() - interval '4 days', 'rig-coachee-2');

INSERT INTO coaching.session_notes (id, session_id, coachee_id, coach_id, content, visibility, created_at, updated_at) VALUES
  ('rig-note-shared', 'rig-session-9003', 'rig-coachee-1', 'rig-coach-voll',
   'Gegen Heiler früh Anti-Heal kaufen und den Kauf nicht bis zum Midgame schieben.', 'shared_with_user',
   now() - interval '5 days', now() - interval '5 days'),
  ('rig-note-private', 'rig-session-9003', 'rig-coachee-1', 'rig-coach-voll',
   'Interne Notiz: wirkt unsicher beim Rotieren, beim nächsten Mal Replay anschauen.', 'coach_only',
   now() - interval '5 days', now() - interval '5 days'),
  ('rig-note-urlaub', 'rig-session-urlaub-1', 'rig-coachee-1', 'rig-coach-urlaub',
   'Takeaway von Coach Urlaub: Seven-Ult nur hinter Deckung starten.', 'shared_with_user',
   now() - interval '12 days', now() - interval '12 days'),
  ('rig-note-urlaub-private', 'rig-session-urlaub-1', 'rig-coachee-1', 'rig-coach-urlaub',
   'Interne Notiz von Coach Urlaub, nur für ihn sichtbar.', 'coach_only',
   now() - interval '12 days', now() - interval '12 days');

INSERT INTO coaching.request_opt_outs (bot_request_id, coach_discord_id, created_at) VALUES
  (9001, 900000000000000002, now() - interval '2 days'),
  (9001, 900000000000000003, now() - interval '2 days');

INSERT INTO coaching.suggestion_log (bot_request_id, coach_discord_id, kind, cycle, sent_at, channel, reason,
    reaction, reacted_at, respond_by) VALUES
  (9001, '900000000000000001', 'wish', 0, now() - interval '3 days', 'dm', 'wish', NULL, NULL, now() - interval '2 days'),
  (9001, '900000000000000002', 'suggestion', 0, now() - interval '3 days', 'dm', 'empty_profile', 'no_time', now() - interval '2 days', now() - interval '2 days'),
  (9001, '900000000000000003', 'suggestion', 0, now() - interval '3 days', 'dm', 'hero', 'released', now() - interval '60 hours', now() - interval '2 days'),
  (9002, '900000000000000001', 'suggestion', 0, now() - interval '8 days', 'dm', 'hero', NULL, NULL, now() - interval '7 days 12 hours'),
  (9002, '900000000000000001', 'assignment', 0, now() - interval '7 days 12 hours', 'mention', 'no_match', 'claimed', now() - interval '7 days', now() - interval '6 days 12 hours'),
  (9004, '900000000000000002', 'assignment', 0, now() - interval '1 hour', 'dm', 'no_match', NULL, NULL, now() + interval '23 hours'),
  (9005, '900000000000000003', 'suggestion', 0, now() - interval '120 days', 'dm', 'hero', 'claimed', now() - interval '119 days', now() - interval '119 days'),
  (9003, '900000000000000001', 'wish', 0, now() - interval '20 days', 'dm', 'wish', 'claimed', now() - interval '19 days', now() - interval '19 days');

INSERT INTO core.users (discord_id, username, global_name) VALUES
  (900000000000000101, 'rig_spieler_eins', 'Spieler Eins'),
  (900000000000000102, 'rig_spieler_zwei', 'Spieler Zwei');

INSERT INTO core.steam_links (discord_id, steam_id64, verified, linked_at, steam_id, steam_display_name, primary_account, updated_at) VALUES
  (900000000000000101, 76561197960269970, true, now() - interval '30 days', '76561197960269970', 'Spieler Eins', true, now() - interval '30 days');

UPDATE coaching.coachees SET current_focus = 'Rotationen nach dem ersten Kill' WHERE id = 'rig-coachee-1';

COMMIT;
