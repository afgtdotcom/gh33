import React, { useState, useEffect, useRef } from 'react'
import { Button } from './ui/Button'
import { Input } from './ui/Input'
import { ChatMessage, Participant, supabase } from '../lib/supabase'
import { Send, Paperclip, X, Download, FileText, Image, Video } from 'lucide-react'
import { formatTime, formatFileSize } from '../lib/utils'

interface ChatPanelProps {
  meetingId: string
  currentParticipant: Participant
  participants: Participant[]
  onClose: () => void
}

export const ChatPanel: React.FC<ChatPanelProps> = ({
  meetingId,
  currentParticipant,
  participants,
  onClose
}) => {
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [newMessage, setNewMessage] = useState('')
  const [isUploading, setIsUploading] = useState(false)
  const messagesEndRef = useRef<HTMLDivElement>(null)
  const fileInputRef = useRef<HTMLInputElement>(null)

  // Load messages
  useEffect(() => {
    // For demo, create mock messages
    const mockMessages = [
      {
        id: 'msg-1',
        meeting_id: meetingId,
        sender_id: 'demo-sender',
        message: 'Welcome to PulseMeet! This is a demo chat.',
        message_type: 'text' as const,
        is_private: false,
        created_at: new Date().toISOString(),
        sender: { name: 'System', id: 'system' }
      }
    ]
    setMessages(mockMessages)
    return
    
    loadMessages()
    
    // Subscribe to new messages
    const channel = supabase
      .channel(`chat:${meetingId}`)
      .on(
        'postgres_changes',
        {
          event: 'INSERT',
          schema: 'public',
          table: 'chat_messages',
          filter: `meeting_id=eq.${meetingId}`
        },
        (payload) => {
          const newMessage = payload.new as ChatMessage
          // Get sender info
          const sender = participants.find(p => p.id === newMessage.sender_id)
          if (sender) {
            newMessage.sender = sender
          }
          setMessages(prev => [...prev, newMessage])
        }
      )
      .subscribe()

    return () => {
      supabase.removeChannel(channel)
    }
  }, [meetingId, participants])

  // Auto scroll to bottom
  useEffect(() => {
    scrollToBottom()
  }, [messages])

  const loadMessages = async () => {
    const { data, error } = await supabase
      .from('chat_messages')
      .select('*')
      .eq('meeting_id', meetingId)
      .order('created_at', { ascending: true })

    if (error) {
      console.error('Error loading messages:', error)
      return
    }

    // Add sender info to messages
    const messagesWithSenders = data.map(msg => ({
      ...msg,
      sender: participants.find(p => p.id === msg.sender_id)
    }))

    setMessages(messagesWithSenders)
  }

  const scrollToBottom = () => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' })
  }

  const sendMessage = async () => {
    if (!newMessage.trim()) return

    const { error } = await supabase
      .from('chat_messages')
      .insert({
        meeting_id: meetingId,
        sender_id: currentParticipant.id,
        message: newMessage.trim(),
        message_type: 'text'
      })

    if (error) {
      console.error('Error sending message:', error)
      return
    }

    setNewMessage('')
  }

  const handleKeyPress = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault()
      sendMessage()
    }
  }

  const handleFileUpload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    if (!file) return

    // Check file size (max 10MB)
    if (file.size > 10 * 1024 * 1024) {
      alert('File size must be less than 10MB')
      return
    }
    setIsUploading(true)

    try {
      // Upload file to Supabase Storage
      const fileExt = file.name.split('.').pop()
      const fileName = `${Date.now()}.${fileExt}`
      const filePath = `meeting-files/${meetingId}/${fileName}`

      const { data: uploadData, error: uploadError } = await supabase.storage
        .from('meeting-files')
        .upload(filePath, file)

      if (uploadError) throw uploadError

      // Get public URL
      const { data: urlData } = supabase.storage
        .from('meeting-files')
        .getPublicUrl(filePath)

      if (!urlData.publicUrl) {
        throw new Error('Failed to get file URL')
      }
      // Save file info to database
      const { error: dbError } = await supabase
        .from('shared_files')
        .insert({
          meeting_id: meetingId,
          sender_id: currentParticipant.id,
          file_name: file.name,
          file_url: urlData.publicUrl,
          file_type: file.type,
          file_size: file.size
        })

      if (dbError) throw dbError

      // Send chat message about file
      await supabase
        .from('chat_messages')
        .insert({
          meeting_id: meetingId,
          sender_id: currentParticipant.id,
          message: `Shared file: ${file.name}`,
          message_type: 'file'
        })

    } catch (error) {
      console.error('Error uploading file:', error)
      alert('Failed to upload file. Please try again.')
    } finally {
      setIsUploading(false)
      if (fileInputRef.current) {
        fileInputRef.current.value = ''
      }
    }
  }

  const getFileIcon = (fileType: string) => {
    if (fileType.startsWith('image/')) return <Image size={16} />
    if (fileType.startsWith('video/')) return <Video size={16} />
    return <FileText size={16} />
  }

  return (
    <div className="w-80 bg-white dark:bg-gray-900 border-l border-gray-200 dark:border-gray-700 flex flex-col h-full">
      {/* Header */}
      <div className="p-4 border-b border-gray-200 dark:border-gray-700 flex items-center justify-between">
        <h3 className="text-lg font-semibold text-gray-900 dark:text-gray-100">
          Chat
        </h3>
        <Button variant="ghost" size="sm" onClick={onClose} className="p-1">
          <X size={20} />
        </Button>
      </div>

      {/* Messages */}
      <div className="flex-1 overflow-y-auto p-4 space-y-4">
        {messages.map((message) => {
          const isOwn = message.sender_id === currentParticipant.id
          const sender = message.sender || { name: 'Unknown' }

          return (
            <div
              key={message.id}
              className={`flex ${isOwn ? 'justify-end' : 'justify-start'}`}
            >
              <div className={`max-w-xs ${isOwn ? 'order-2' : 'order-1'}`}>
                {!isOwn && (
                  <div className="text-xs text-gray-500 dark:text-gray-400 mb-1">
                    {sender.name}
                  </div>
                )}
                <div
                  className={`px-3 py-2 rounded-lg ${
                    isOwn
                      ? 'bg-purple-600 text-white'
                      : 'bg-gray-100 dark:bg-gray-800 text-gray-900 dark:text-gray-100'
                  }`}
                >
                  <p className="text-sm">{message.message}</p>
                  <div className={`text-xs mt-1 ${isOwn ? 'text-purple-200' : 'text-gray-500 dark:text-gray-400'}`}>
                    {formatTime(message.created_at)}
                  </div>
                </div>
              </div>
            </div>
          )
        })}
        <div ref={messagesEndRef} />
      </div>

      {/* Input */}
      <div className="p-4 border-t border-gray-200 dark:border-gray-700">
        <div className="flex items-end gap-2">
          <div className="flex-1">
            <textarea
              value={newMessage}
              onChange={(e) => setNewMessage(e.target.value)}
              onKeyPress={handleKeyPress}
              placeholder="Type a message..."
              className="w-full px-3 py-2 border border-gray-300 dark:border-gray-600 rounded-lg resize-none bg-white dark:bg-gray-800 text-gray-900 dark:text-gray-100 focus:outline-none focus:ring-2 focus:ring-purple-500"
              rows={3}
            />
          </div>
          <div className="flex flex-col gap-2">
            <Button
              variant="ghost"
              size="sm"
              onClick={() => fileInputRef.current?.click()}
              disabled={isUploading}
              className="p-2"
            >
              <Paperclip size={18} />
            </Button>
            <Button
              variant="primary"
              size="sm"
              onClick={sendMessage}
              disabled={!newMessage.trim()}
              className="p-2"
            >
              <Send size={18} />
            </Button>
          </div>
        </div>
        
        <input
          ref={fileInputRef}
          type="file"
          onChange={handleFileUpload}
          className="hidden"
          accept="*/*"
        />
      </div>
    </div>
  )
}