import { createServerClient } from '@supabase/ssr'
import { cookies } from 'next/headers'
import { NextResponse } from 'next/server'

export async function GET(request: Request) {
  const { searchParams, origin } = new URL(request.url)
  const code = searchParams.get('code')
  let next = searchParams.get('next') ?? '/'

  // Mencegah Open Redirect (tolak protocol-relative //, backslash, dan cross-origin)
  if (!next.startsWith('/') || next.startsWith('//') || next.includes('\\')) {
    next = '/'
  } else {
    try {
      const resolved = new URL(next, origin)
      if (resolved.origin !== origin) {
        next = '/'
      } else {
        next = `${resolved.pathname}${resolved.search}${resolved.hash}`
      }
    } catch {
      next = '/'
    }
  }

  if (code) {
    const cookieStore = cookies() // Next.js 14: Tidak perlu await
    
    const supabase = createServerClient(
      process.env.NEXT_PUBLIC_SUPABASE_URL!,
      process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
      {
        cookies: {
          getAll() {
            return cookieStore.getAll()
          },
          setAll(cookiesToSet) {
            try {
              cookiesToSet.forEach(({ name, value, options }) =>
                cookieStore.set(name, value, options)
              )
            } catch (error) {
              // Abaikan error jika dipanggil dari Server Component
              console.error("Cookie set error:", error)
            }
          },
        },
      }
    )
    
    const { error } = await supabase.auth.exchangeCodeForSession(code)
    
    if (!error) {
      return NextResponse.redirect(`${origin}${next}`)
    } else {
      console.error("Auth Error Detail:", error.message)
    }
  }

  return NextResponse.redirect(`${origin}/login?error=auth_failed`)
}