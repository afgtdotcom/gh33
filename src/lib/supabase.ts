import { createClient } from '@supabase/supabase-js'

const supabaseUrl = import.meta.env.VITE_SUPABASE_URL || 'https://your-project.supabase.co'
const supabaseAnonKey = import.meta.env.VITE_SUPABASE_ANON_KEY || 'your-anon-key'

// For demo purposes, we'll create a mock client if env vars are missing
const isDemo = supabaseUrl === 'https://your-project.supabase.co' || supabaseAnonKey === 'your-anon-key'

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  realtime: {
    params: {
      eventsPerSecond: 10
    }
  },
  auth: {
    persistSession: false
  }
})

// Mock functions for demo mode
const mockMeeting = {
  id: 'demo-meeting-id',
  meeting_code: 'demo123456',
  title: 'Demo Meeting',
  access_level: 'public' as const,
  max_participants: 30,
  is_active: true,
  created_at: new Date().toISOString(),
  expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
}

const mockParticipant = {
  id: 'demo-participant-id',
  meeting_id: 'demo-meeting-id',
  name: 'Demo User',
  role: 'host' as const,
  status: 'active' as const,
  joined_at: new Date().toISOString(),
  is_video_on: true,
  is_audio_on: true,
  peer_id: 'demo-peer-id'
}

export type Meeting = {
  id: string
  host_id?: string
  title: string
  meeting_code: string
  access_level: 'public' | 'private' | 'password'
  password?: string
  max_participants: number
  is_active: boolean
  created_at: string
  expires_at: string
}

export type Participant = {
  id: string
  meeting_id: string
  user_id?: string
  name: string
  role: 'host' | 'participant' | 'guest'
  status: 'active' | 'talking' | 'idle' | 'left'
  joined_at: string
  left_at?: string
  is_video_on: boolean
  is_audio_on: boolean
  peer_id?: string
}

export type ChatMessage = {
  id: string
  meeting_id: string
  sender_id: string
  message: string
  message_type: 'text' | 'file' | 'system'
  is_private: boolean
  recipient_id?: string
  created_at: string
  sender?: Participant
}

export type SharedFile = {
  id: string
  meeting_id: string
  sender_id: string
  file_name: string
  file_url: string
  file_type: string
  file_size: number
  created_at: string
  sender?: Participant
}

export type WebRTCSignal = {
  id: string
  meeting_id: string
  from_participant_id: string
  to_participant_id: string
  signal_type: 'offer' | 'answer' | 'ice-candidate'
  signal_data: any
  processed: boolean
  created_at: string
}

// Helper functions
export const generateMeetingCode = (): string => {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789'
  let result = ''
  for (let i = 0; i < 10; i++) {
    result += chars.charAt(Math.floor(Math.random() * chars.length))
  }
  return result
}

export const createMeeting = async (title: string = 'Quick Meeting', accessLevel: 'public' | 'private' | 'password' = 'public', password?: string) => {
  if (isDemo) {
    return { ...mockMeeting, title, access_level: accessLevel, password }
  }
  
  const meetingCode = generateMeetingCode()
  
  const { data, error } = await supabase
    .from('meetings')
    .insert({
      meeting_code: meetingCode,
      title,
      access_level: accessLevel,
      password,
      is_active: true
    })
    .select()
    .single()

  if (error) throw error
  return data
}

export const joinMeeting = async (meetingCode: string, name: string, password?: string) => {
  if (isDemo) {
    return { 
      meeting: mockMeeting, 
      participant: { ...mockParticipant, name: name.trim() }
    }
  }
  
  // First, get the meeting
  const { data: meeting, error: meetingError } = await supabase
    .from('meetings')
    .select('*')
    .eq('meeting_code', meetingCode)
    .eq('is_active', true)
    .single()

  if (meetingError || !meeting) {
    throw new Error('Meeting not found or inactive')
  }

  // Check password if required
  if (meeting.access_level === 'password' && meeting.password !== password) {
    throw new Error('Incorrect password')
  }

  // Check if meeting is full
  const { count } = await supabase
    .from('participants')
    .select('*', { count: 'exact', head: true })
    .eq('meeting_id', meeting.id)
    .neq('status', 'left')

  if (count && count >= meeting.max_participants) {
    throw new Error('Meeting is full')
  }

  // Determine role (first participant becomes host)
  const isHost = count === 0

  // Join as participant
  const { data: participant, error: participantError } = await supabase
    .from('participants')
    .insert({
      meeting_id: meeting.id,
      name: name.trim(),
      role: isHost ? 'host' : 'participant',
      peer_id: `peer_${Date.now()}_${Math.random().toString(36).substr(2, 9)}`
    })
    .select()
    .single()

  if (participantError) throw participantError

  return { meeting, participant }
}