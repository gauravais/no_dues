import React from 'react'
import { Link } from 'react-router-dom'
import { Button } from '@/components/ui/button'
import { useDocumentTitle } from '@/hooks/useDocumentTitle'
import { APP_NAME } from '@/config/brand'
import '@fontsource-variable/geist'
import '@/components/workspace-design.css'
import { FileQuestion, ArrowLeft } from 'lucide-react'

export function NotFoundPage() {
  useDocumentTitle('404 Page Not Found')
  return (
    <div className="nd-workspace nd-utility-page min-h-screen flex flex-col items-center justify-center p-6 text-center">
      <Link to="/" className="nd-work-brand mb-8">
        <img src="/favicon.svg" alt="" width="40" height="40" />
        <span><strong>{APP_NAME}</strong><small>Clearance & refunds</small></span>
      </Link>
      <div className="nd-verify-icon flex h-16 w-16 items-center justify-center rounded-full bg-zinc-100 text-zinc-900 mb-6">
        <FileQuestion className="h-8 w-8" />
      </div>
      <h1 className="font-heading text-4xl font-normal tracking-tight text-foreground mb-2">
        404 — Page Not Found
      </h1>
      <p className="text-sm text-muted-foreground max-w-md mb-8">
        The requested resource does not exist or has been moved. Check the URL or return to the homepage.
      </p>
      <div className="flex gap-4">
        <Button asChild variant="outline">
          <Link to="/" className="gap-2">
            <ArrowLeft className="w-4 h-4" />
            Back to Home
          </Link>
        </Button>
      </div>
    </div>
  )
}

export default NotFoundPage
