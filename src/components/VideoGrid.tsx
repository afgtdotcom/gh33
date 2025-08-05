import React from 'react'
import { PeerConnection } from '../hooks/useWebRTC'
import { Participant } from '../lib/supabase'
import { Mic, MicOff, Video, VideoOff, User, Wifi, WifiOff } from 'lucide-react'

interface VideoGridProps {
  localVideoRef: React.RefObject<HTMLVideoElement>
  localParticipant: Participant
  peers: Map<string, PeerConnection>
  participants: Participant[]
  isVideoEnabled: boolean
  isAudioEnabled: boolean
  connectionStates?: Map<string, RTCPeerConnectionState>
}

export const VideoGrid: React.FC<VideoGridProps> = ({
  localVideoRef,
  localParticipant,
  peers,
  participants,
  isVideoEnabled,
  isAudioEnabled,
  connectionStates = new Map()
}) => {
  const getGridLayout = (count: number) => {
    if (count <= 1) return { cols: 'grid-cols-1', rows: 'grid-rows-1' }
    if (count <= 2) return { cols: 'grid-cols-2', rows: 'grid-rows-1' }
    if (count <= 4) return { cols: 'grid-cols-2', rows: 'grid-rows-2' }
    if (count <= 6) return { cols: 'grid-cols-3', rows: 'grid-rows-2' }
    if (count <= 9) return { cols: 'grid-cols-3', rows: 'grid-rows-3' }
    return { cols: 'grid-cols-4', rows: 'grid-rows-4' }
  }

  const allParticipants = [localParticipant, ...participants]
  const { cols, rows } = getGridLayout(allParticipants.length)

  return (
    <div className={`grid ${cols} ${rows} gap-2 h-full p-4 auto-rows-fr`}>
      {/* Local video */}
      <LocalVideo
        videoRef={localVideoRef}
        participant={localParticipant}
        isVideoEnabled={isVideoEnabled}
        isAudioEnabled={isAudioEnabled}
      />

      {/* Remote videos */}
      {participants.map((participant) => {
        const peerConnection = peers.get(participant.id)
        const connectionState = connectionStates.get(participant.id)
        
        return (
          <RemoteVideo
            key={participant.id}
            participant={participant}
            peerConnection={peerConnection}
            connectionState={connectionState}
          />
        )
      })}
    </div>
  )
}

const LocalVideo: React.FC<{
  videoRef: React.RefObject<HTMLVideoElement>
  participant: Participant
  isVideoEnabled: boolean
  isAudioEnabled: boolean
}> = ({ videoRef, participant, isVideoEnabled, isAudioEnabled }) => {
  return (
    <div className="relative bg-gray-900 rounded-lg overflow-hidden aspect-video group">
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={`w-full h-full object-cover transition-opacity duration-300 ${
          !isVideoEnabled ? 'opacity-0' : ''
        }`}
      />
      
      {!isVideoEnabled && (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-purple-600 to-blue-600">
          <div className="w-16 h-16 bg-white/20 rounded-full flex items-center justify-center backdrop-blur-sm">
            <User size={32} className="text-white" />
          </div>
        </div>
      )}
      
      {/* Controls overlay */}
      <div className="absolute bottom-3 left-3 flex gap-2">
        <div className={`p-2 rounded-full backdrop-blur-sm ${
          isAudioEnabled ? 'bg-green-600/80' : 'bg-red-600/80'
        }`}>
          {isAudioEnabled ? (
            <Mic size={14} className="text-white" />
          ) : (
            <MicOff size={14} className="text-white" />
          )}
        </div>
        <div className={`p-2 rounded-full backdrop-blur-sm ${
          isVideoEnabled ? 'bg-green-600/80' : 'bg-red-600/80'
        }`}>
          {isVideoEnabled ? (
            <Video size={14} className="text-white" />
          ) : (
            <VideoOff size={14} className="text-white" />
          )}
        </div>
      </div>
      
      {/* Name tag */}
      <div className="absolute bottom-3 right-3 bg-black/60 backdrop-blur-sm px-3 py-1 rounded-full text-white text-sm font-medium">
        {participant.name} (You)
      </div>

      {/* Speaking indicator */}
      {participant.status === 'talking' && (
        <div className="absolute inset-0 border-4 border-green-400 rounded-lg pointer-events-none animate-pulse" />
      )}
    </div>
  )
}

const RemoteVideo: React.FC<{
  participant: Participant
  peerConnection?: PeerConnection
  connectionState?: RTCPeerConnectionState
}> = ({ participant, peerConnection, connectionState }) => {
  const videoRef = React.useRef<HTMLVideoElement>(null)

  React.useEffect(() => {
    if (videoRef.current && peerConnection?.stream) {
      videoRef.current.srcObject = peerConnection.stream
    } else if (videoRef.current && !peerConnection?.stream) {
      videoRef.current.srcObject = null
    }
  }, [peerConnection?.stream])

  const getConnectionIcon = () => {
    switch (connectionState) {
      case 'connecting':
        return <Wifi size={16} className="text-yellow-400 animate-pulse" />
      case 'connected':
        return <Wifi size={16} className="text-green-400" />
      case 'failed':
      case 'disconnected':
        return <WifiOff size={16} className="text-red-400" />
      default:
        return null
    }
  }

  const getConnectionText = () => {
    switch (connectionState) {
      case 'connecting':
        return 'Connecting...'
      case 'failed':
        return 'Connection failed'
      case 'disconnected':
        return 'Reconnecting...'
      default:
        return null
    }
  }

  return (
    <div className="relative bg-gray-900 rounded-lg overflow-hidden aspect-video group">
      <video
        ref={videoRef}
        autoPlay
        playsInline
        className={`w-full h-full object-cover transition-opacity duration-300 ${
          !participant.is_video_on || !peerConnection?.stream ? 'opacity-0' : ''
        }`}
      />
      
      {(!participant.is_video_on || !peerConnection?.stream) && (
        <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-blue-600 to-purple-600">
          <div className="w-16 h-16 bg-white/20 rounded-full flex items-center justify-center backdrop-blur-sm">
            <User size={32} className="text-white" />
          </div>
        </div>
      )}
      
      {/* Connection status overlay */}
      {(connectionState === 'connecting' || connectionState === 'failed' || connectionState === 'disconnected') && (
        <div className="absolute inset-0 flex items-center justify-center bg-black/60 backdrop-blur-sm">
          <div className="text-center text-white">
            {getConnectionIcon()}
            <p className="mt-2 text-sm">{getConnectionText()}</p>
          </div>
        </div>
      )}
      
      {/* Controls overlay */}
      <div className="absolute bottom-3 left-3 flex gap-2">
        <div className={`p-2 rounded-full backdrop-blur-sm ${
          participant.is_audio_on ? 'bg-green-600/80' : 'bg-red-600/80'
        }`}>
          {participant.is_audio_on ? (
            <Mic size={14} className="text-white" />
          ) : (
            <MicOff size={14} className="text-white" />
          )}
        </div>
        <div className={`p-2 rounded-full backdrop-blur-sm ${
          participant.is_video_on ? 'bg-green-600/80' : 'bg-red-600/80'
        }`}>
          {participant.is_video_on ? (
            <Video size={14} className="text-white" />
          ) : (
            <VideoOff size={14} className="text-white" />
          )}
        </div>
        {getConnectionIcon() && (
          <div className="p-2 rounded-full backdrop-blur-sm bg-gray-600/80">
            {getConnectionIcon()}
          </div>
        )}
      </div>
      
      {/* Name tag */}
      <div className="absolute bottom-3 right-3 bg-black/60 backdrop-blur-sm px-3 py-1 rounded-full text-white text-sm font-medium">
        {participant.name}
      </div>

      {/* Speaking indicator */}
      {participant.status === 'talking' && connectionState === 'connected' && (
        <div className="absolute inset-0 border-4 border-green-400 rounded-lg pointer-events-none animate-pulse" />
      )}

      {/* Host indicator */}
      {participant.role === 'host' && (
        <div className="absolute top-3 left-3 bg-yellow-600/80 backdrop-blur-sm px-2 py-1 rounded-full text-white text-xs font-medium">
          Host
        </div>
      )}
    </div>
  )
}