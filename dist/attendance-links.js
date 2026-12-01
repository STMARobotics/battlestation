export function validAttendanceLinks(workspace){
 const links=workspace.attendanceLinks;if(links===undefined)return true;
 return !!links&&typeof links==='object'&&!Array.isArray(links)&&Object.keys(links).length<=500&&new Set(Object.values(links)).size===Object.keys(links).length&&Object.entries(links).every(([id,member])=>workspace.students?.some(s=>s.id===id)&&typeof member==='string'&&/^[A-Za-z0-9:_-]{1,200}$/.test(member));
}
export function withoutAttendanceLinks(workspace){
 const {attendanceLinks,adminAccess,...visible}=workspace;
 if(visible.auditLog)visible.auditLog=visible.auditLog.filter(entry=>!entry.changes?.attendanceLinks);
 return visible;
}
