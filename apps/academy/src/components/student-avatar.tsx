/** Round photo of the student, or their initials. The size comes from `className`. */
export function StudentAvatar({ name, photo, className }: { name: string; photo: string | null; className: string }) {
  const initials = name.trim().split(/\s+/).map((part) => part[0]).slice(0, 2).join('').toUpperCase();
  return photo
    ? <img src={photo} alt="" className={`${className} shrink-0 rounded-full object-cover`} />
    : <span aria-hidden="true" className={`${className} inline-flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-emerald-600 to-emerald-800 font-bold text-white`}>{initials}</span>;
}
