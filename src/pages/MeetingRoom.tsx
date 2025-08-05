import React, { useState, useEffect } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { VideoGrid } from '../components/VideoGrid'
import { MeetingControls } from '../components/MeetingControls'
import { ChatPanel } from '../components/ChatPanel'
import { ParticipantsPanel } from '../components/ParticipantsPanel'
import { useWebRTC } from '../hooks/useWebRTC'
import { useParticipants } from '../hooks/useParticipants'
import { supabase, Meeting, Participant, joinMeeting } from '../lib/supabase'
import { Button } from '../components/ui/Button'
import { Input } from '../components/ui/Input'
import { Loader2, AlertCircle } from 'lucide-react'

export const MeetingRoom: React.FC = () => {
  const { code } = useParams<{ code: string }>()
  const navigate = useNavigate()
  
  const [meeting, setMeeting] = useState<Meeting | null>(null)
  const [currentParticipant, setCurrentParticipant] = useState<Participant | null>(null)
  const [isJoined, setIsJoined] = useState(false)
  const [joinForm, setJoinForm] = useState({ name: '', password: '' })
  const [showChat, setShowChat] = useState(false)
  const [showParticipants, setShowParticipants] = useState(false)
  const [isLoading, setIsLoading] = useState(true)
  const [isJoining, setIsJoining] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const { participants, otherParticipants, updateParticipantStatus, removeParticipant } = useParticipants(
    meeting?.id || '', 
    currentParticipant?.id
  )

  const {
    localVideoRef,
    peers,
    isVideoEnabled,
    isAudioEnabled,
    isScreenSharing,
    connectionStates,
    toggleVideo,
    toggleAudio,
    startScreenShare,
    stopScreenShare,
    connectToPeer,
    removePeer,
    cleanup
  } = useWebRTC(meeting?.id || '', currentParticipant?.id || '')

  // Load meeting on mount
  useEffect(() => {
    if (!code) {
      navigate('/')
      return
    }

    loadMeeting()
  }, [code])

  // Connect to new participants
  useEffect(() => {
    if (!currentParticipant || !isJoined) return

    otherParticipants.forEach(participant => {
      if (participant.peer_id && !peers.has(participant.id)) {
        connectToPeer(participant.id)
      }
    })
  }, [otherParticipants, currentParticipant, isJoined, peers, connectToPeer])

  // Cleanup on unmount
  useEffect(() => {
    return () => {
      cleanup()
    }
  }, [cleanup])

  const loadMeeting = async () => {
    try {
      // For demo purposes, accept any meeting code
      if (!code) {
        setError('Invalid meeting code')
        return
      }
      
      // Create a demo meeting for any code
      const demoMeeting = {
        id: `meeting-${code}`,
        meeting_code: code,
        title: 'Demo Meeting',
        access_level: 'public' as const,
        max_participants: 30,
        is_active: true,
        created_at: new Date().toISOString(),
        expires_at: new Date(Date.now() + 24 * 60 * 60 * 1000).toISOString()
      }
      
      setMeeting(demoMeeting)
      return
      
      const { data, error } = await supabase
        .from('meetings')
        .select('*')
        .eq('meeting_code', code)
        .eq('is_active', true)
        .single()

      if (error || !data) {
        setError('Meeting not found or has ended')
        return
      }

      // Check if meeting has expired
      if (new Date(data.expires_at) < new Date()) {
        setError('Meeting has expired')
        return
      }

      setMeeting(data)
    } catch (error) {
      console.error('Error loading meeting:', error)
      setError('Error loading meeting')
    } finally {
      setIsLoading(false)
    }
  }

  const handleJoinMeeting = async () => {
    if (!meeting || !joinForm.name.trim()) return

    // Validate name length
    if (joinForm.name.trim().length < 2) {
      setError('Name must be at least 2 characters long')
      return
    }

    if (joinForm.name.trim().length > 50) {
      setError('Name must be less than 50 characters')
      return
    }
    setIsJoining(true)
    setError(null)

    try {
      // Create demo participant
      const demoParticipant = {
        id: `participant-${Date.now()}`,
        meeting_id: meeting.id,
        name: joinForm.name.trim(),
        role: 'host' as const,
        status: 'active' as const,
        joined_at: new Date().toISOString(),
        is_video_on: true,
        is_audio_on: true,
        peer_id: `peer-${Date.now()}`
      }
      
      setCurrentParticipant(demoParticipant)
      setIsJoined(true)
      return
      
      const { participant } = await joinMeeting(
        meeting.meeting_code,
        joinForm.name.trim(),
        joinForm.password || undefined
      )

      setCurrentParticipant(participant)
      setIsJoined(true)

      // Log the join event
      await supabase
        .from('meeting_logs')
        .insert({
          meeting_id: meeting.id,
          participant_id: participant.id,
          action_type: 'join',
          details: { name: participant.name }
        })
        .catch(error => {
          console.warn('Failed to log join event:', error)
          // Don't fail the join process for logging errors
        })

    } catch (error: any) {
      console.error('Error joining meeting:', error)
      setError(error.message || 'Error joining meeting')
    } finally {
      setIsJoining(false)
    }
  }

  const handleLeaveMeeting = async () => {
    if (!currentParticipant || !meeting) return

    try {
      // Update participant status
      await supabase
        .from('participants')
        .update({ 
          status: 'left',
          left_at: new Date().toISOString()
        })
        .eq('id', currentParticipant.id)

      // Log the leave event
      await supabase
        .from('meeting_logs')
        .insert({
          meeting_id: meeting.id,
          participant_id: currentParticipant.id,
          action_type: 'leave',
          details: { name: currentParticipant.name }
        })

      cleanup()
      navigate('/')
    } catch (error) {
      console.error('Error leaving meeting:', error)
      navigate('/')
    }
  }

  const handleShareMeeting = async () => {
    const meetingUrl = `${window.location.origin}/meet/${code}`
    
    if (navigator.share) {
      try {
        await navigator.share({
          title: `Join ${meeting?.title || 'Meeting'}`,
          text: `Join me in this video meeting`,
          url: meetingUrl
        })
      } catch (error) {
        // Fallback to clipboard
        await navigator.clipboard.writeText(meetingUrl)
        alert('Meeting link copied to clipboard!')
      }
    } else {
      await navigator.clipboard.writeText(meetingUrl)
      alert('Meeting link copied to clipboard!')
    }
  }

  const handleToggleScreenShare = () => {
    if (isScreenSharing) {
      stopScreenShare()
    } else {
      startScreenShare()
    }
  }

  const handleRemoveParticipant = async (participantId: string) => {
    if (currentParticipant?.role !== 'host') return
    
    await removeParticipant(participantId)
    removePeer(participantId)
  }

  const handleMuteParticipant = async (participantId: string) => {
    if (currentParticipant?.role !== 'host') return
    
    await updateParticipantStatus(participantId, { is_audio_on: false })
  }

  // Loading state
  if (isLoading) {
    return (
      <div className="min-h-screen bg-gray-900 flex items-center justify-center">
        <div className="flex items-center gap-3 text-white">
          <Loader2 className="animate-spin" size={24} />
          <span className="text-xl">Loading meeting...</span>
        </div>
      </div>
    )
  }

  // Error state
  if (error) {
    return (
      <div className="min-h-screen bg-gray-900 flex items-center justify-center">
        <div className="text-center max-w-md">
          <AlertCircle className="mx-auto mb-4 text-red-400" size={48} />
          <div className="text-red-400 text-xl mb-4">{error}</div>
          <Button onClick={() => navigate('/')} variant="primary">
            Go Home
          </Button>
        </div>
      </div>
    )
  }

  // Join form
  if (!isJoined) {
    return (
      <div className="min-h-screen bg-gradient-to-br from-purple-900 via-blue-900 to-indigo-900 flex items-center justify-center p-4">
        <div className="bg-white/10 backdrop-blur-sm rounded-2xl p-8 max-w-md w-full border border-white/20">
          <div className="text-center mb-8">
            <h1 className="text-3xl font-bold text-white mb-2">Join Meeting</h1>
            <p className="text-gray-300">
              {meeting?.title} • {participants.length} participants
            </p>
          </div>

          <div className="space-y-4">
            <Input
              label="Your Name"
              placeholder="Enter your name"
              value={joinForm.name}
              onChange={(e) => setJoinForm(prev => ({ ...prev, name: e.target.value }))}
              onKeyPress={(e) => e.key === 'Enter' && !meeting?.password && handleJoinMeeting()}
              className="bg-white/10 border-white/20 text-white placeholder-gray-400"
            />

            {meeting?.access_level === 'password' && (
              <Input
                label="Meeting Password"
                type="password"
                placeholder="Enter password"
                value={joinForm.password}
                onChange={(e) => setJoinForm(prev => ({ ...prev, password: e.target.value }))}
                onKeyPress={(e) => e.key === 'Enter' && handleJoinMeeting()}
                className="bg-white/10 border-white/20 text-white placeholder-gray-400"
              />
            )}

            {error && (
              <div className="text-red-400 text-sm text-center bg-red-400/10 p-3 rounded-lg">
                {error}
              </div>
            )}

            <Button
              onClick={handleJoinMeeting}
              variant="primary"
              size="lg"
              className="w-full"
              disabled={!joinForm.name.trim() || isJoining}
            >
              {isJoining ? (
                <div className="flex items-center gap-2">
                  <Loader2 className="animate-spin" size={20} />
                  Joining...
                </div>
              ) : (
                'Join Meeting'
              )}
            </Button>
          </div>

          <div className="mt-6 text-center text-sm text-gray-400">
            <p>By joining, you agree to our terms of service</p>
          </div>
        </div>
      </div>
    )
  }

  return (
    <div className="h-screen bg-gray-900 flex relative overflow-hidden">
      {/* Main Video Area */}
      <div className={`flex-1 flex flex-col transition-all duration-300 ${(showChat || showParticipants) ? 'mr-80' : ''}`}>
        <VideoGrid
          localVideoRef={localVideoRef}
          localParticipant={currentParticipant!}
          peers={peers}
          participants={otherParticipants}
          isVideoEnabled={isVideoEnabled}
          isAudioEnabled={isAudioEnabled}
          connectionStates={connectionStates}
        />
      </div>

      {/* Chat Panel */}
      {showChat && (
        <div className="absolute right-0 top-0 h-full z-10">
          <ChatPanel
            meetingId={meeting!.id}
            currentParticipant={currentParticipant!}
            participants={participants}
            onClose={() => setShowChat(false)}
          />
        </div>
      )}

      {/* Participants Panel */}
      {showParticipants && (
        <div className="absolute right-0 top-0 h-full z-10">
          <ParticipantsPanel
            participants={participants}
            currentParticipant={currentParticipant!}
            onClose={() => setShowParticipants(false)}
            onRemoveParticipant={handleRemoveParticipant}
            onMuteParticipant={handleMuteParticipant}
          />
        </div>
      )}

      {/* Meeting Controls */}
      <MeetingControls
        isVideoEnabled={isVideoEnabled}
        isAudioEnabled={isAudioEnabled}
        isScreenSharing={isScreenSharing}
        onToggleVideo={toggleVideo}
        onToggleAudio={toggleAudio}
        onToggleScreenShare={handleToggleScreenShare}
        onToggleChat={() => {
          setShowChat(!showChat)
          setShowParticipants(false)
        }}
        onToggleParticipants={() => {
          setShowParticipants(!showParticipants)
          setShowChat(false)
        }}
        onLeaveMeeting={handleLeaveMeeting}
        onShareMeeting={handleShareMeeting}
        participantCount={participants.length}
      />

      {/* Connection Status Indicator */}
      {Array.from(connectionStates.entries()).some(([_, state]) => state === 'connecting' || state === 'failed') && (
        <div className="absolute top-4 right-4 bg-yellow-600 text-white px-3 py-1 rounded-lg text-sm">
          {Array.from(connectionStates.entries()).filter(([_, state]) => state === 'connecting').length > 0 && 'Connecting...'}
          {Array.from(connectionStates.entries()).filter(([_, state]) => state === 'failed').length > 0 && 'Connection issues'}
        </div>
      )}
    </div>
  )
}