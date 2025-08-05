import React from 'react'
import { BrowserRouter as Router, Routes, Route } from 'react-router-dom'
import { HomePage } from './pages/HomePage'
import { MeetingRoom } from './pages/MeetingRoom'
import { supportsWebRTC } from './lib/utils'

function App() {
  // Check WebRTC support
  React.useEffect(() => {
    if (!supportsWebRTC()) {
      console.warn('WebRTC is not fully supported in this browser')
    }
  }, [])

  return (
    <Router>
      <div className="App">
        <Routes>
          <Route path="/" element={<HomePage />} />
          <Route path="/meet/:code" element={<MeetingRoom />} />
          <Route path="*" element={<HomePage />} />
        </Routes>
      </div>
    </Router>
  )
}

export default App