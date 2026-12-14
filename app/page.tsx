import { cookies } from 'next/headers';
import App from '@/components/App';
import Login from '@/components/Login';
import { COOKIE_NAME, verifySession } from '@/lib/auth';

export const dynamic = 'force-dynamic';

export default async function Page() {
  const jar = await cookies();
  const unlocked = verifySession(jar.get(COOKIE_NAME)?.value);
  return unlocked ? <App /> : <Login />;
}
