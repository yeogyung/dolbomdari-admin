export function useAnalytics() {
  const { gtag } = useGtag()

  const setUserContext = (role: string, worksiteId?: string) => {
    gtag('set', 'user_properties', {
      user_role: role,
      worksite_id: worksiteId || 'all',
    })
  }

  const trackAction = (domain: 'attendance' | 'roster' | 'request', actionName: string, extra?: Record<string, any>) => {
    gtag('event', `click_${domain}_action`, {
      action_name: actionName,
      ...extra,
    })
  }

  return { setUserContext, trackAction }
}