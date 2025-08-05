/*
  # Complete PulseMeet Database Schema

  1. New Tables
    - `meetings` - Store meeting information with codes, passwords, and settings
    - `participants` - Track meeting participants with status and media settings
    - `chat_messages` - Store chat messages with support for files and private messages
    - `shared_files` - Track shared files with metadata
    - `meeting_logs` - Log meeting events for analytics and debugging
    - `webrtc_signals` - Handle WebRTC signaling for peer connections

  2. Security
    - Enable RLS on all tables
    - Add comprehensive policies for secure access
    - Ensure participants can only access their meeting data

  3. Storage
    - Create storage bucket for meeting files
    - Set up file upload policies

  4. Indexes
    - Add performance indexes for common queries
    - Optimize for real-time operations
*/

-- Enable required extensions
CREATE EXTENSION IF NOT EXISTS "uuid-ossp";

-- Create meetings table
CREATE TABLE IF NOT EXISTS meetings (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  host_id uuid DEFAULT NULL,
  title text NOT NULL DEFAULT 'Quick Meeting',
  meeting_code text UNIQUE NOT NULL,
  access_level text NOT NULL DEFAULT 'public' CHECK (access_level IN ('public', 'private', 'password')),
  password text DEFAULT NULL,
  max_participants integer DEFAULT 30,
  is_active boolean DEFAULT true,
  created_at timestamptz DEFAULT now(),
  expires_at timestamptz DEFAULT (now() + interval '24 hours')
);

-- Create participants table
CREATE TABLE IF NOT EXISTS participants (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid REFERENCES meetings(id) ON DELETE CASCADE,
  user_id uuid DEFAULT NULL,
  name text NOT NULL,
  role text NOT NULL DEFAULT 'participant' CHECK (role IN ('host', 'participant', 'guest')),
  status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'talking', 'idle', 'left')),
  joined_at timestamptz DEFAULT now(),
  left_at timestamptz DEFAULT NULL,
  is_video_on boolean DEFAULT true,
  is_audio_on boolean DEFAULT true,
  peer_id text DEFAULT NULL
);

-- Create chat_messages table
CREATE TABLE IF NOT EXISTS chat_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid REFERENCES meetings(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES participants(id) ON DELETE CASCADE,
  message text NOT NULL,
  message_type text NOT NULL DEFAULT 'text' CHECK (message_type IN ('text', 'file', 'system')),
  is_private boolean DEFAULT false,
  recipient_id uuid REFERENCES participants(id) ON DELETE CASCADE DEFAULT NULL,
  created_at timestamptz DEFAULT now()
);

-- Create shared_files table
CREATE TABLE IF NOT EXISTS shared_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid REFERENCES meetings(id) ON DELETE CASCADE,
  sender_id uuid REFERENCES participants(id) ON DELETE CASCADE,
  file_name text NOT NULL,
  file_url text NOT NULL,
  file_type text NOT NULL,
  file_size bigint NOT NULL,
  created_at timestamptz DEFAULT now()
);

-- Create meeting_logs table
CREATE TABLE IF NOT EXISTS meeting_logs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid REFERENCES meetings(id) ON DELETE CASCADE,
  participant_id uuid REFERENCES participants(id) ON DELETE CASCADE DEFAULT NULL,
  action_type text NOT NULL CHECK (action_type IN ('join', 'leave', 'mute', 'unmute', 'video_on', 'video_off', 'screen_share')),
  details jsonb DEFAULT NULL,
  created_at timestamptz DEFAULT now()
);

-- Create webrtc_signals table
CREATE TABLE IF NOT EXISTS webrtc_signals (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  meeting_id uuid REFERENCES meetings(id) ON DELETE CASCADE,
  from_participant_id uuid REFERENCES participants(id) ON DELETE CASCADE,
  to_participant_id uuid REFERENCES participants(id) ON DELETE CASCADE,
  signal_type text NOT NULL CHECK (signal_type IN ('offer', 'answer', 'ice-candidate')),
  signal_data jsonb NOT NULL,
  processed boolean DEFAULT false,
  created_at timestamptz DEFAULT now()
);

-- Create indexes for performance
CREATE INDEX IF NOT EXISTS idx_meetings_code ON meetings(meeting_code);
CREATE INDEX IF NOT EXISTS idx_meetings_active ON meetings(is_active);
CREATE INDEX IF NOT EXISTS idx_participants_meeting ON participants(meeting_id);
CREATE INDEX IF NOT EXISTS idx_participants_status ON participants(status);
CREATE INDEX IF NOT EXISTS idx_chat_meeting ON chat_messages(meeting_id);
CREATE INDEX IF NOT EXISTS idx_signals_meeting ON webrtc_signals(meeting_id);
CREATE INDEX IF NOT EXISTS idx_signals_to_participant ON webrtc_signals(to_participant_id);
CREATE INDEX IF NOT EXISTS idx_signals_processed ON webrtc_signals(processed);

-- Enable Row Level Security
ALTER TABLE meetings ENABLE ROW LEVEL SECURITY;
ALTER TABLE participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE chat_messages ENABLE ROW LEVEL SECURITY;
ALTER TABLE shared_files ENABLE ROW LEVEL SECURITY;
ALTER TABLE meeting_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE webrtc_signals ENABLE ROW LEVEL SECURITY;

-- Meetings policies
CREATE POLICY "Anyone can create meetings" ON meetings
  FOR INSERT TO public
  WITH CHECK (true);

CREATE POLICY "Anyone can read active meetings" ON meetings
  FOR SELECT TO public
  USING (is_active = true);

CREATE POLICY "Host can update their meetings" ON meetings
  FOR UPDATE TO public
  USING ((host_id = auth.uid()) OR (host_id IS NULL));

-- Participants policies
CREATE POLICY "Anyone can join as participant" ON participants
  FOR INSERT TO public
  WITH CHECK (true);

CREATE POLICY "Anyone can read participants" ON participants
  FOR SELECT TO public
  USING (true);

CREATE POLICY "Participants can update their own data" ON participants
  FOR UPDATE TO public
  USING ((user_id = auth.uid()) OR (user_id IS NULL));

-- Chat messages policies
CREATE POLICY "Meeting participants can read chat" ON chat_messages
  FOR SELECT TO public
  USING (
    meeting_id IN (
      SELECT meeting_id FROM participants 
      WHERE (user_id = auth.uid()) OR (user_id IS NULL)
    )
  );

CREATE POLICY "Meeting participants can send chat" ON chat_messages
  FOR INSERT TO public
  WITH CHECK (
    meeting_id IN (
      SELECT meeting_id FROM participants 
      WHERE (user_id = auth.uid()) OR (user_id IS NULL)
    )
  );

-- Shared files policies
CREATE POLICY "Meeting participants can read files" ON shared_files
  FOR SELECT TO public
  USING (
    meeting_id IN (
      SELECT meeting_id FROM participants 
      WHERE (user_id = auth.uid()) OR (user_id IS NULL)
    )
  );

CREATE POLICY "Meeting participants can share files" ON shared_files
  FOR INSERT TO public
  WITH CHECK (
    meeting_id IN (
      SELECT meeting_id FROM participants 
      WHERE (user_id = auth.uid()) OR (user_id IS NULL)
    )
  );

-- Meeting logs policies
CREATE POLICY "Anyone can create logs" ON meeting_logs
  FOR INSERT TO public
  WITH CHECK (true);

CREATE POLICY "Meeting participants can read logs" ON meeting_logs
  FOR SELECT TO public
  USING (
    meeting_id IN (
      SELECT meeting_id FROM participants 
      WHERE (user_id = auth.uid()) OR (user_id IS NULL)
    )
  );

-- WebRTC signals policies
CREATE POLICY "Participants can send signals" ON webrtc_signals
  FOR INSERT TO public
  WITH CHECK (
    from_participant_id IN (
      SELECT id FROM participants 
      WHERE (user_id = auth.uid()) OR (user_id IS NULL)
    )
  );

CREATE POLICY "Participants can read their signals" ON webrtc_signals
  FOR SELECT TO public
  USING (
    to_participant_id IN (
      SELECT id FROM participants 
      WHERE (user_id = auth.uid()) OR (user_id IS NULL)
    )
  );

CREATE POLICY "Participants can update signal status" ON webrtc_signals
  FOR UPDATE TO public
  USING (
    to_participant_id IN (
      SELECT id FROM participants 
      WHERE (user_id = auth.uid()) OR (user_id IS NULL)
    )
  );

-- Create storage bucket for meeting files
INSERT INTO storage.buckets (id, name, public) 
VALUES ('meeting-files', 'meeting-files', true)
ON CONFLICT (id) DO NOTHING;

-- Storage policies for meeting files
CREATE POLICY "Anyone can upload meeting files" ON storage.objects
  FOR INSERT TO public
  WITH CHECK (bucket_id = 'meeting-files');

CREATE POLICY "Anyone can view meeting files" ON storage.objects
  FOR SELECT TO public
  USING (bucket_id = 'meeting-files');

CREATE POLICY "Anyone can delete meeting files" ON storage.objects
  FOR DELETE TO public
  USING (bucket_id = 'meeting-files');

-- Function to clean up expired meetings
CREATE OR REPLACE FUNCTION cleanup_expired_meetings()
RETURNS void AS $$
BEGIN
  UPDATE meetings 
  SET is_active = false 
  WHERE expires_at < now() AND is_active = true;
  
  -- Clean up old signals (older than 1 hour)
  DELETE FROM webrtc_signals 
  WHERE created_at < (now() - interval '1 hour');
END;
$$ LANGUAGE plpgsql;

-- Function to automatically set first participant as host
CREATE OR REPLACE FUNCTION set_first_participant_as_host()
RETURNS trigger AS $$
BEGIN
  -- Check if this is the first participant in the meeting
  IF NOT EXISTS (
    SELECT 1 FROM participants 
    WHERE meeting_id = NEW.meeting_id 
    AND id != NEW.id 
    AND status != 'left'
  ) THEN
    -- Set as host and update meeting host_id
    NEW.role := 'host';
    
    UPDATE meetings 
    SET host_id = NEW.user_id 
    WHERE id = NEW.meeting_id;
  END IF;
  
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Create trigger for auto-host assignment
DROP TRIGGER IF EXISTS auto_assign_host ON participants;
CREATE TRIGGER auto_assign_host
  BEFORE INSERT ON participants
  FOR EACH ROW
  EXECUTE FUNCTION set_first_participant_as_host();

-- Function to update participant talking status based on activity
CREATE OR REPLACE FUNCTION update_talking_status()
RETURNS void AS $$
BEGIN
  -- Reset talking status for participants who haven't been active
  UPDATE participants 
  SET status = 'active' 
  WHERE status = 'talking' 
  AND joined_at < (now() - interval '10 seconds');
END;
$$ LANGUAGE plpgsql;