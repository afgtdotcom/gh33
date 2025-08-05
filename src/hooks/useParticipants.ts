import { useEffect, useState } from 'react'
import { supabase, Participant } from '../lib/supabase'

export function useParticipants(meetingId: string, currentParticipantId?: string) {
  const [participants, setParticipants] = useState<Participant[]>([])
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    if (!meetingId) {
      setLoading(false)
      return
    }

    // For demo, create mock participants
    const mockParticipants = [
      {
        id: currentParticipantId || 'demo-participant-1',
        meeting_id: meetingId,
        name: 'You',
        role: 'host' as const,
        status: 'active' as const,
        joined_at: new Date().toISOString(),
        is_video_on: true,
        is_audio_on: true,
        peer_id: 'demo-peer-1'
      }
    ]
    
    setParticipants(mockParticipants)
    setLoading(false)
    return

    loadParticipants()

    // Subscribe to participant changes
    const channel = supabase
      .channel(`participants:${meetingId}`)
      .on(
        'postgres_changes',
        {
          event: '*',
          schema: 'public',
          table: 'participants',
          filter: `meeting_id=eq.${meetingId}`
        },
        (payload) => {
          if (payload.eventType === 'INSERT') {
            const newParticipant = payload.new as Participant
            setParticipants(prev => {
              const exists = prev.find(p => p.id === newParticipant.id)
              if (exists) return prev
              return [...prev, newParticipant]
            })
          } else if (payload.eventType === 'UPDATE') {
            const updatedParticipant = payload.new as Participant
            setParticipants(prev => 
              prev.map(p => p.id === updatedParticipant.id ? updatedParticipant : p)
            )
          } else if (payload.eventType === 'DELETE') {
            const deletedParticipant = payload.old as Participant
            setParticipants(prev => 
              prev.filter(p => p.id !== deletedParticipant.id)
            )
          }
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [meetingId])

  const loadParticipants = async () => {
    try {
      const { data, error } = await supabase
        .from('participants')
        .select('*')
        .eq('meeting_id', meetingId)
        .neq('status', 'left')
        .order('joined_at', { ascending: true })

      if (error) throw error

      setParticipants(data || [])
    } catch (error) {
      console.error('Error loading participants:', error)
    } finally {
      setLoading(false)
    }
  }

  const updateParticipantStatus = async (participantId: string, updates: Partial<Participant>) => {
    try {
      const { error } = await supabase
        .from('participants')
        .update(updates)
        .eq('id', participantId)

      if (error) throw error
    } catch (error) {
      console.error('Error updating participant:', error)
    }
  }

  const removeParticipant = async (participantId: string) => {
    try {
      const { error } = await supabase
        .from('participants')
        .update({ 
          status: 'left',
          left_at: new Date().toISOString()
        })
        .eq('id', participantId)

      if (error) throw error
    } catch (error) {
      console.error('Error removing participant:', error)
    }
  }

  const activeParticipants = participants.filter(p => p.status !== 'left')
  const otherParticipants = activeParticipants.filter(p => p.id !== currentParticipantId)

  return {
    participants: activeParticipants,
    otherParticipants,
    loading,
    updateParticipantStatus,
    removeParticipant,
    refreshParticipants: loadParticipants
  }
}