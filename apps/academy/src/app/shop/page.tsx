'use client';

import { signInStorage } from '../../lib/owner-view';
import { useEffect, useState } from 'react';
import { ShopPanel } from '../../components/shop-panel';
import { cardStyle } from '../../lib/institute-api';

export default function ShopPage() {
  const [token, setToken] = useState<string | null | undefined>();
  useEffect(() => { setToken(signInStorage.getItem('yogaos_student_token')); }, []);
  if (token === undefined) return null;
  return token ? <ShopPanel key={token} token={token} /> : <p className={cardStyle}>The shop opens with the login your studio gave you when you joined as a student.</p>;
}
