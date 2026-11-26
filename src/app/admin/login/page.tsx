import { redirect } from 'next/navigation';
import { currentAdmin } from '@/lib/auth';
import { LoginForm } from './LoginForm';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Admin sign in' };

export default async function LoginPage() {
  if (await currentAdmin()) redirect('/admin');
  return (
    <div className="login">
      <div className="card">
        <div className="brand" style={{ marginBottom: 6 }}><i /> Room Stager</div>
        <h2 style={{ marginBottom: 18 }}>Admin sign in</h2>
        <LoginForm />
      </div>
    </div>
  );
}
