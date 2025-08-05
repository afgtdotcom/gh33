import { useEffect, useRef, useState, useCallback } from 'react'
import { supabase, Participant, WebRTCSignal } from '../lib/supabase'

export interface PeerConnection {
  peerId: string
  peer: RTCPeerConnection
  stream?: MediaStream
  dataChannel?: RTCDataChannel
}

const ICE_SERVERS = [
  { urls: 'stun:stun.l.google.com:19302' },
  { urls: 'stun:stun1.l.google.com:19302' },
  { urls: 'stun:stun2.l.google.com:19302' }
]

export function useWebRTC(meetingId: string, participantId: string) {
  const [localStream, setLocalStream] = useState<MediaStream | null>(null)
  const [peers, setPeers] = useState<Map<string, PeerConnection>>(new Map())
  const [isVideoEnabled, setIsVideoEnabled] = useState(true)
  const [isAudioEnabled, setIsAudioEnabled] = useState(true)
  const [isScreenSharing, setIsScreenSharing] = useState(false)
  const [connectionStates, setConnectionStates] = useState<Map<string, RTCPeerConnectionState>>(new Map())
  
  const localVideoRef = useRef<HTMLVideoElement>(null)
  const peersRef = useRef<Map<string, PeerConnection>>(new Map())
  const signalChannelRef = useRef<any>(null)

  // Initialize local media stream
  useEffect(() => {
    if (!meetingId || !participantId) return
    
    const initializeMedia = async () => {
      try {
        const constraints = {
          video: {
            width: { ideal: 1280, max: 1920 },
            height: { ideal: 720, max: 1080 },
            frameRate: { ideal: 30, max: 60 }
          },
          audio: {
            echoCancellation: true,
            noiseSuppression: true,
            autoGainControl: true
          }
        }
        
        const stream = await navigator.mediaDevices.getUserMedia(constraints)
        setLocalStream(stream)
        
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = stream
        }
      } catch (error) {
        console.error('Error accessing media devices:', error)
        // Try with basic constraints
        try {
          const basicStream = await navigator.mediaDevices.getUserMedia({
            video: true,
            audio: true
          })
          setLocalStream(basicStream)
          if (localVideoRef.current) {
            localVideoRef.current.srcObject = basicStream
          }
        } catch (basicError) {
          console.error('Error with basic media access:', basicError)
        }
      }
    }

    initializeMedia()

    return () => {
      if (localStream) {
        localStream.getTracks().forEach(track => track.stop())
      }
    }
  }, [])

  // Setup signaling channel
  useEffect(() => {
    if (!meetingId || !participantId) return

    // For demo, skip real signaling
    return

    const channel = supabase
      .channel(`webrtc:${meetingId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'webrtc_signals',
          filter: `to_participant_id=eq.${participantId}`
        },
        handleSignal
      )
      .subscribe()

    signalChannelRef.current = channel

    return () => {
      if (signalChannelRef.current) {
        supabase.removeChannel(signalChannelRef.current)
      }
    }
  }, [meetingId, participantId])

  const handleSignal = async (payload: any) => {
    const signal: WebRTCSignal = payload.new
    
    // Ignore processed signals
    if (signal.processed) return
    
    try {
      const peerConnection = peersRef.current.get(signal.from_participant_id)
      
      if (signal.signal_type === 'offer') {
        await handleOffer(signal)
      } else if (signal.signal_type === 'answer') {
        if (peerConnection) {
          await peerConnection.peer.setRemoteDescription(signal.signal_data)
        }
      } else if (signal.signal_type === 'ice-candidate') {
        if (peerConnection && signal.signal_data.candidate) {
          await peerConnection.peer.addIceCandidate(new RTCIceCandidate(signal.signal_data))
        }
      }

      // Mark signal as processed
      await supabase
        .from('webrtc_signals')
        .update({ processed: true })
        .eq('id', signal.id)

    } catch (error) {
      console.error('Error handling signal:', error)
      
      // Mark signal as processed even on error to prevent retry loops
      await supabase
        .from('webrtc_signals')
        .update({ processed: true })
        .eq('id', signal.id)
        .catch(() => {}) // Ignore errors when marking as processed
    }
  }

  const handleOffer = async (signal: WebRTCSignal) => {
    const peer = createPeerConnection(signal.from_participant_id)
    
    await peer.setRemoteDescription(signal.signal_data)
    const answer = await peer.createAnswer()
    await peer.setLocalDescription(answer)

    // Send answer
    await sendSignal(signal.from_participant_id, 'answer', answer)
  }

  const createPeerConnection = (targetParticipantId: string): RTCPeerConnection => {
    const peer = new RTCPeerConnection({ iceServers: ICE_SERVERS })
    
    // Add local stream
    if (localStream) {
      localStream.getTracks().forEach(track => {
        peer.addTrack(track, localStream)
      })
    }

    // Handle remote stream
    peer.ontrack = (event) => {
      const [remoteStream] = event.streams
      const peerConnection = peersRef.current.get(targetParticipantId)
      if (peerConnection) {
        peerConnection.stream = remoteStream
        setPeers(new Map(peersRef.current))
      }
    }

    // Handle ICE candidates
    peer.onicecandidate = (event) => {
      if (event.candidate) {
        sendSignal(targetParticipantId, 'ice-candidate', event.candidate)
      }
    }

    // Handle connection state changes
    peer.onconnectionstatechange = () => {
      setConnectionStates(prev => new Map(prev).set(targetParticipantId, peer.connectionState))
      
      if (peer.connectionState === 'failed' || peer.connectionState === 'disconnected') {
        // Attempt to reconnect
        setTimeout(() => {
          if (peer.connectionState === 'failed') {
            removePeer(targetParticipantId)
          }
        }, 5000)
      }
    }

    // Create data channel for additional communication
    const dataChannel = peer.createDataChannel('messages', {
      ordered: true
    })
    
    peer.ondatachannel = (event) => {
      const channel = event.channel
      channel.onmessage = (event) => {
        console.log('Received data channel message:', event.data)
      }
    }

    const peerConnection: PeerConnection = {
      peerId: targetParticipantId,
      peer,
      dataChannel
    }

    peersRef.current.set(targetParticipantId, peerConnection)
    setPeers(new Map(peersRef.current))

    return peer
  }

  const sendSignal = async (toParticipantId: string, signalType: 'offer' | 'answer' | 'ice-candidate', signalData: any) => {
    try {
      await supabase
        .from('webrtc_signals')
        .insert({
          meeting_id: meetingId,
          from_participant_id: participantId,
          to_participant_id: toParticipantId,
          signal_type: signalType,
          signal_data: signalData
        })
    } catch (error) {
      console.error('Error sending signal:', error)
    }
  }

  const connectToPeer = async (targetParticipantId: string) => {
    if (peersRef.current.has(targetParticipantId)) return

    const peer = createPeerConnection(targetParticipantId)
    
    try {
      const offer = await peer.createOffer({
        offerToReceiveAudio: true,
        offerToReceiveVideo: true
      })
      
      await peer.setLocalDescription(offer)
      await sendSignal(targetParticipantId, 'offer', offer)
    } catch (error) {
      console.error('Error creating offer:', error)
    }
  }

  const removePeer = (participantId: string) => {
    const peerConnection = peersRef.current.get(participantId)
    if (peerConnection) {
      peerConnection.peer.close()
      if (peerConnection.dataChannel) {
        peerConnection.dataChannel.close()
      }
      peersRef.current.delete(participantId)
      setPeers(new Map(peersRef.current))
      setConnectionStates(prev => {
        const newStates = new Map(prev)
        newStates.delete(participantId)
        return newStates
      })
    }
  }

  const toggleVideo = useCallback(async () => {
    if (localStream) {
      const videoTrack = localStream.getVideoTracks()[0]
      if (videoTrack) {
        videoTrack.enabled = !videoTrack.enabled
        setIsVideoEnabled(videoTrack.enabled)
        
        // Update participant status in database
        await supabase
          .from('participants')
          .update({ is_video_on: videoTrack.enabled })
          .eq('id', participantId)
      }
    }
  }, [localStream, participantId])

  const toggleAudio = useCallback(async () => {
    if (localStream) {
      const audioTrack = localStream.getAudioTracks()[0]
      if (audioTrack) {
        audioTrack.enabled = !audioTrack.enabled
        setIsAudioEnabled(audioTrack.enabled)
        
        // Update participant status in database
        await supabase
          .from('participants')
          .update({ is_audio_on: audioTrack.enabled })
          .eq('id', participantId)
      }
    }
  }, [localStream, participantId])

  const startScreenShare = async () => {
    try {
      const screenStream = await navigator.mediaDevices.getDisplayMedia({
        video: {
          cursor: 'always',
          displaySurface: 'monitor'
        },
        audio: true
      })
      
      setIsScreenSharing(true)
      
      // Replace video track in all peer connections
      const videoTrack = screenStream.getVideoTracks()[0]
      if (videoTrack && localStream) {
        const oldVideoTrack = localStream.getVideoTracks()[0]
        
        peersRef.current.forEach(({ peer }) => {
          const sender = peer.getSenders().find(s => s.track === oldVideoTrack)
          if (sender) {
            sender.replaceTrack(videoTrack)
          }
        })

        // Replace in local stream
        localStream.removeTrack(oldVideoTrack)
        localStream.addTrack(videoTrack)
        
        if (localVideoRef.current) {
          localVideoRef.current.srcObject = localStream
        }
      }

      screenStream.getVideoTracks()[0].onended = () => {
        stopScreenShare()
      }
    } catch (error) {
      console.error('Error starting screen share:', error)
    }
  }

  const stopScreenShare = async () => {
    if (!localStream) return
    
    try {
      setIsScreenSharing(false)
      
      // Get new camera stream
      const newStream = await navigator.mediaDevices.getUserMedia({
        video: {
          width: { ideal: 1280, max: 1920 },
          height: { ideal: 720, max: 1080 }
        },
        audio: true
      })
      
      const newVideoTrack = newStream.getVideoTracks()[0]
      const oldVideoTrack = localStream.getVideoTracks()[0]
      
      // Replace screen track with camera track
      peersRef.current.forEach(({ peer }) => {
        const sender = peer.getSenders().find(s => s.track === oldVideoTrack)
        if (sender) {
          sender.replaceTrack(newVideoTrack)
        }
      })

      // Update local stream
      localStream.removeTrack(oldVideoTrack)
      localStream.addTrack(newVideoTrack)
      oldVideoTrack.stop()
      
      if (localVideoRef.current) {
        localVideoRef.current.srcObject = localStream
      }
    } catch (error) {
      console.error('Error stopping screen share:', error)
    }
  }

  const cleanup = () => {
    // Close all peer connections
    peersRef.current.forEach(({ peer, dataChannel }) => {
      peer.close()
      if (dataChannel) {
        dataChannel.close()
      }
    })
    peersRef.current.clear()
    setPeers(new Map())

    // Stop local stream
    if (localStream) {
      localStream.getTracks().forEach(track => track.stop())
    }

    // Remove signaling channel
    if (signalChannelRef.current) {
      supabase.removeChannel(signalChannelRef.current)
    }
  }

  return {
    localStream,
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
  }
}