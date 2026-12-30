
        window.novaRecordAudioUrls = window.novaRecordAudioUrls || new Set();
// Download links for files shown to the signed-in student.
const medixDownloadSources = new Map();
let medixCurrentAudioDownload = null;

function rememberMedixDownload(url, path) {
    if (url && path) medixDownloadSources.set(url, path);
}

function safeMedixFileUrl(value) {
    if (typeof value !== 'string' || !value.trim()) return '';
    try {
        const url = new URL(value, document.baseURI);
        return /^https?:$/.test(url.protocol) ? url.href : '';
    } catch (_) { return ''; }
}

function medixDownloadLink(url, name, className = '', iconOnly = false) {
    if (!safeMedixFileUrl(url) || isTelegramPostUrl(url)) return '';
    return '<a href="' + escapeHtml(url) + '" download="' + escapeHtml(name || '') + '" data-medix-download="' + escapeHtml(url) + '" data-medix-filename="' + escapeHtml(name || '') + '" class="' + escapeHtml(className) + '" title="تنزيل" aria-label="تنزيل الملف"><i class="fa-solid fa-download"></i>' + (iconOnly ? '' : ' تنزيل') + '</a>';
}

function medixDownloadFilename(name, path) {
    let result = String(name || '').replace(/[\\/:*?"<>|\x00-\x1f]/g, '_').trim() || 'MEDIX-file';
    let extension = '';
    try {
        const pathname = new URL(path || '', document.baseURI).pathname;
        extension = decodeURIComponent(pathname).match(/\.([a-z0-9]{1,10})$/i)?.[0] || '';
    } catch (_) {}
    if (extension && !/\.[a-z0-9]{1,10}$/i.test(result)) result += extension;
    return result;
}

function saveMedixBlob(blob, filename) {
    const objectUrl = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = objectUrl;
    link.download = filename;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(objectUrl), 60000);
}

function showMedixDownloadFallback(url, filename) {
    const dialog = document.createElement('dialog');
    dialog.dir = 'rtl';
    dialog.style.cssText = 'max-width:min(420px,90vw);padding:22px;border:1px solid #d4af37;border-radius:14px;background:#161616;color:#f5ebdf;font-family:inherit';
    const text = document.createElement('p');
    text.textContent = 'المتصفح لم يتمكن من تنزيل الملف مباشرة. افتح الرابط واحفظ الملف من قائمة المتصفح.';
    const link = document.createElement('a');
    link.href = url;
    link.download = filename;
    link.target = '_blank';
    link.rel = 'noopener noreferrer';
    link.textContent = 'فتح رابط الملف';
    link.style.cssText = 'color:#f3dc91;margin-left:16px';
    const close = document.createElement('button');
    close.type = 'button';
    close.textContent = 'إغلاق';
    close.onclick = () => dialog.close();
    dialog.append(text, link, close);
    dialog.addEventListener('close', () => dialog.remove(), { once: true });
    document.body.append(dialog);
    dialog.showModal();
}

async function downloadMedixFile(url, name) {
    if(!mxResourceCanOpen(url))return;
    const original = safeMedixFileUrl(url);
    if (!original || isTelegramPostUrl(original)) return;
    if(typeof medixTrackSiteEvent==='function'){
        const active=[pdfCurrentFile,medixCurrentAudioDownload].find(file=>file?.url===url);
        const meta=active||getProgressMetadata(url);
        medixTrackSiteEvent('file_download',meta.block||meta.block_code,meta.subject||meta.subject_name,name||meta.name||meta.resource_title);
    }
    let source = medixDownloadSources.get(url) || medixDownloadSources.get(original) || '';
    // Saved Supabase links may have expired. Recover the object path from the URL.
    if (!source) {
        try {
            const parsed = new URL(original);
            const prefix = '/storage/v1/object/sign/nova-academic-files/';
            if (parsed.origin === new URL(SUPABASE_URL).origin && parsed.pathname.startsWith(prefix)) {
                source = decodeURIComponent(parsed.pathname.slice(prefix.length));
            }
        } catch (_) {}
    }
    const filename = medixDownloadFilename(name, source || original);
    let target = original;
    try {
        if (source.startsWith('url:')) {
            target = safeMedixFileUrl(source.slice(4));
            if (!target) throw new Error('Invalid file URL');
        } else if (source.startsWith('gdrive:')) {
            target = await mxDriveTicket(source.slice(7));
            if (window.MedixNativeApp) {
                await window.MedixNativeApp.saveFile(target, filename);
                return;
            }
            if (!window.MedixNativeApp) {
                const link = document.createElement('a');
                link.href = target + '&download=1';
                link.download = filename;
                document.body.append(link); link.click(); link.remove();
                return;
            }
        } else if (source.startsWith('r2:')) {
            throw new Error('هذا الملف محفوظ في تخزين R2 القديم، والتكامل غير مفعل. يلزم ترحيله إلى Supabase Storage.');
        } else if (source) {
            let bucket = 'nova-academic-files', path = source;
            if (source.startsWith('bucket:')) {
                const separator = source.indexOf(':', 7);
                if (separator < 0) throw new Error('Invalid bucket path');
                bucket = source.slice(7, separator);
                path = source.slice(separator + 1);
            }
            const { data, error } = await supabaseClient.storage.from(bucket).createSignedUrl(path, 60, { download: filename });
            if (error || !data?.signedUrl) throw error || new Error('Download URL unavailable');
            const link = document.createElement('a');
            link.href = data.signedUrl;
            link.download = filename;
            document.body.append(link);
            link.click();
            link.remove();
            return;
        }
    } catch (error) {
        console.warn('MEDIX download authorization failed:', error);
        alert('تعذر تجهيز تنزيل الملف. جرّب تحديث الصفحة وتأكد من صلاحية الوصول.');
        return;
    }
    try {
        const response = await fetch(target, { credentials: new URL(target).origin === location.origin ? 'same-origin' : 'omit' });
        if (!response.ok) throw new Error('HTTP ' + response.status);
        saveMedixBlob(await response.blob(), filename);
    } catch (error) {
        console.warn('MEDIX direct download unavailable:', error);
        showMedixDownloadFallback(target, filename);
    }
}

document.addEventListener('click', event => {
    const link = event.target.closest('a[data-medix-download]');
    if (!link || event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
    event.preventDefault();
    downloadMedixFile(link.dataset.medixDownload, link.dataset.medixFilename);
});

        function isAudioUrl(url) { const value=String(url||'');return /\.(mp3|m4a|wav|ogg|aac)(?:[?#]|$)/i.test(value)||window.novaRecordAudioUrls.has(value); }
        function telegramPostId(url){try{const u=new URL(url),host=u.hostname.toLowerCase();if(!['t.me','www.t.me','telegram.me','www.telegram.me'].includes(host))return'';let p=u.pathname.split('/').filter(Boolean);if(p[0]==='s')p.shift();if(!p.length||p[0]==='c'||p[0]==='joinchat')return'';const ids=p.slice(1).filter(x=>/^\d+$/.test(x));return ids.length?p[0]+'/'+ids[ids.length-1]:'';}catch(_){return'';}}
        function isTelegramPostUrl(url){return !!telegramPostId(url);}
        function openTelegramRecord(url,title,subject,block,type,subType){if(!mxBlockCanOpen(block)||!mxResourceCanOpen(url))return;window.mxTelegramBlock=block;const post=telegramPostId(url);if(!post){window.open(url,'_blank','noopener,noreferrer');return;}document.getElementById('telegramRecordTitle').textContent=title||'تسجيل تيليجرام';const host=document.getElementById('telegramRecordEmbed');host.replaceChildren();const script=document.createElement('script');script.async=true;script.src='https://telegram.org/js/telegram-widget.js?22';script.setAttribute('data-telegram-post',post);script.setAttribute('data-width','100%');host.appendChild(script);document.getElementById('telegramRecordModal').style.display='flex';setLastOpened({url,name:title,subject,block,type,subType,fileType:'record'});}
        function openNOVARecord(url,title,subject,block,type,subType){if(!mxBlockCanOpen(block)||!mxResourceCanOpen(url))return;if(isTelegramPostUrl(url)){openTelegramRecord(url,title,subject,block,type,subType);return;}if(isAudioUrl(url)){openAudioPlayer(url,title,subject,block,type,subType);return;}window.open(url,'_blank','noopener,noreferrer');setLastOpened({url,name:title,subject,block,type,subType,fileType:'record'});}
        function esc(str) { return String(str).replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/"/g, '&quot;'); }
        function enc(s) {
            return encodeURIComponent(String(s == null ? '' : s))
                .replace(/[!'()*]/g, ch => '%' + ch.charCodeAt(0).toString(16).toUpperCase());
        }
        function dec(s) { return decodeURIComponent(String(s == null ? '' : s)); }
        function escapeHtml(s) { return String(s).replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c])); }

        /* MEDIX authentication uses email + password for every account. */
        function isValidEmail(value) {
            return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(String(value || '').trim());
        }

        const subjectFiles = {
            'Anatomy': {
                'B2': { 'Data': { 'Lectures': [{ name: 'Heart Anatomy', url: 'Heart-Anatomy.pdf' }, { name: 'محاضرة B2-2', url: 'files/anatomy/B2/Lectures/lec2.pdf' }], 'Prelabs': [{ name: 'Prelab B2-1', url: 'files/anatomy/B2/Prelabs/prelab1.pdf' }] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B2', url: 'files/anatomy/B2/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B2 2024', url: 'files/anatomy/B2/PastExams/exam2024.pdf' }] },
                'B3': { 'Data': { 'Lectures': [{ name: 'محاضرة B3-1', url: 'files/anatomy/B3/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B3', url: 'files/anatomy/B3/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B3 2024', url: 'files/anatomy/B3/PastExams/exam2024.pdf' }] },
                'B4': { 'Data': { 'Lectures': [{ name: 'محاضرة B4-1', url: 'files/anatomy/B4/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B4', url: 'files/anatomy/B4/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B4 2024', url: 'files/anatomy/B4/PastExams/exam2024.pdf' }] },
                'B5': { 'Data': { 'Lectures': [{ name: 'محاضرة B5-1', url: 'files/anatomy/B5/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B5', url: 'files/anatomy/B5/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B5 2024', url: 'files/anatomy/B5/PastExams/exam2024.pdf' }] },
            },
            'Biochemistry': {
                'B2': { 'Data': { 'Lectures': [{ name: 'محاضرة B2-1', url: 'files/biochemistry/B2/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B2', url: 'files/biochemistry/B2/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B2 2024', url: 'files/biochemistry/B2/PastExams/exam2024.pdf' }] },
                'B3': { 'Data': { 'Lectures': [{ name: 'محاضرة B3-1', url: 'files/biochemistry/B3/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B3', url: 'files/biochemistry/B3/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B3 2024', url: 'files/biochemistry/B3/PastExams/exam2024.pdf' }] },
                'B4': { 'Data': { 'Lectures': [{ name: 'محاضرة B4-1', url: 'files/biochemistry/B4/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B4', url: 'files/biochemistry/B4/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B4 2024', url: 'files/biochemistry/B4/PastExams/exam2024.pdf' }] },
                'B5': { 'Data': { 'Lectures': [{ name: 'محاضرة B5-1', url: 'files/biochemistry/B5/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B5', url: 'files/biochemistry/B5/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B5 2024', url: 'files/biochemistry/B5/PastExams/exam2024.pdf' }] },
            },
            'Parasitology': {
                'B2': { 'Data': { 'Lectures': [{ name: 'محاضرة B2-1', url: 'files/parasitology/B2/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B2', url: 'files/parasitology/B2/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B2 2024', url: 'files/parasitology/B2/PastExams/exam2024.pdf' }] },
                'B3': { 'Data': { 'Lectures': [{ name: 'محاضرة B3-1', url: 'files/parasitology/B3/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B3', url: 'files/parasitology/B3/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B3 2024', url: 'files/parasitology/B3/PastExams/exam2024.pdf' }] },
                'B4': { 'Data': { 'Lectures': [{ name: 'محاضرة B4-1', url: 'files/parasitology/B4/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B4', url: 'files/parasitology/B4/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B4 2024', url: 'files/parasitology/B4/PastExams/exam2024.pdf' }] },
                'B5': { 'Data': { 'Lectures': [{ name: 'محاضرة B5-1', url: 'files/parasitology/B5/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B5', url: 'files/parasitology/B5/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B5 2024', url: 'files/parasitology/B5/PastExams/exam2024.pdf' }] },
            },
            'Pathology': {
                'B2': { 'Data': { 'Lectures': [{ name: 'محاضرة B2-1', url: 'files/pathology/B2/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B2', url: 'files/pathology/B2/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B2 2024', url: 'files/pathology/B2/PastExams/exam2024.pdf' }] },
                'B3': { 'Data': { 'Lectures': [{ name: 'محاضرة B3-1', url: 'files/pathology/B3/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B3', url: 'files/pathology/B3/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B3 2024', url: 'files/pathology/B3/PastExams/exam2024.pdf' }] },
                'B4': { 'Data': { 'Lectures': [{ name: 'محاضرة B4-1', url: 'files/pathology/B4/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B4', url: 'files/pathology/B4/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B4 2024', url: 'files/pathology/B4/PastExams/exam2024.pdf' }] },
                'B5': { 'Data': { 'Lectures': [{ name: 'محاضرة B5-1', url: 'files/pathology/B5/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B5', url: 'files/pathology/B5/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B5 2024', url: 'files/pathology/B5/PastExams/exam2024.pdf' }] },
            },
            'Physiology': {
                'B2': { 'Data': { 'Lectures': [{ name: 'محاضرة B2-1', url: 'files/physiology/B2/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B2', url: 'files/physiology/B2/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B2 2024', url: 'files/physiology/B2/PastExams/exam2024.pdf' }] },
                'B3': { 'Data': { 'Lectures': [{ name: 'محاضرة B3-1', url: 'files/physiology/B3/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B3', url: 'files/physiology/B3/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B3 2024', url: 'files/physiology/B3/PastExams/exam2024.pdf' }] },
                'B4': { 'Data': { 'Lectures': [{ name: 'محاضرة B4-1', url: 'files/physiology/B4/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B4', url: 'files/physiology/B4/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B4 2024', url: 'files/physiology/B4/PastExams/exam2024.pdf' }] },
                'B5': { 'Data': { 'Lectures': [{ name: 'محاضرة B5-1', url: 'files/physiology/B5/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B5', url: 'files/physiology/B5/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B5 2024', url: 'files/physiology/B5/PastExams/exam2024.pdf' }] },
            },
            'Pharmacology': {
                'B2': { 'Data': { 'Lectures': [{ name: 'محاضرة B2-1', url: 'files/pharmacology/B2/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B2', url: 'files/pharmacology/B2/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B2 2024', url: 'files/pharmacology/B2/PastExams/exam2024.pdf' }] },
                'B3': { 'Data': { 'Lectures': [{ name: 'محاضرة B3-1', url: 'files/pharmacology/B3/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B3', url: 'files/pharmacology/B3/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B3 2024', url: 'files/pharmacology/B3/PastExams/exam2024.pdf' }] },
                'B4': { 'Data': { 'Lectures': [{ name: 'محاضرة B4-1', url: 'files/pharmacology/B4/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B4', url: 'files/pharmacology/B4/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B4 2024', url: 'files/pharmacology/B4/PastExams/exam2024.pdf' }] },
                'B5': { 'Data': { 'Lectures': [{ name: 'محاضرة B5-1', url: 'files/pharmacology/B5/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B5', url: 'files/pharmacology/B5/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B5 2024', url: 'files/pharmacology/B5/PastExams/exam2024.pdf' }] },
            },
            'Microbiology': {
                'B2': { 'Data': { 'Lectures': [{ name: 'محاضرة B2-1', url: 'files/microbiology/B2/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B2', url: 'files/microbiology/B2/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B2 2024', url: 'files/microbiology/B2/PastExams/exam2024.pdf' }] },
                'B3': { 'Data': { 'Lectures': [{ name: 'محاضرة B3-1', url: 'files/microbiology/B3/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B3', url: 'files/microbiology/B3/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B3 2024', url: 'files/microbiology/B3/PastExams/exam2024.pdf' }] },
                'B4': { 'Data': { 'Lectures': [{ name: 'محاضرة B4-1', url: 'files/microbiology/B4/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B4', url: 'files/microbiology/B4/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B4 2024', url: 'files/microbiology/B4/PastExams/exam2024.pdf' }] },
                'B5': { 'Data': { 'Lectures': [{ name: 'محاضرة B5-1', url: 'files/microbiology/B5/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B5', url: 'files/microbiology/B5/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B5 2024', url: 'files/microbiology/B5/PastExams/exam2024.pdf' }] },
            },
            'Histology': {
                'B2': { 'Data': { 'Lectures': [{ name: 'محاضرة B2-1', url: 'files/histology/B2/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B2', url: 'files/histology/B2/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B2 2024', url: 'files/histology/B2/PastExams/exam2024.pdf' }] },
                'B3': { 'Data': { 'Lectures': [{ name: 'محاضرة B3-1', url: 'files/histology/B3/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B3', url: 'files/histology/B3/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B3 2024', url: 'files/histology/B3/PastExams/exam2024.pdf' }] },
                'B4': { 'Data': { 'Lectures': [{ name: 'محاضرة B4-1', url: 'files/histology/B4/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B4', url: 'files/histology/B4/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B4 2024', url: 'files/histology/B4/PastExams/exam2024.pdf' }] },
                'B5': { 'Data': { 'Lectures': [{ name: 'محاضرة B5-1', url: 'files/histology/B5/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B5', url: 'files/histology/B5/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B5 2024', url: 'files/histology/B5/PastExams/exam2024.pdf' }] },
            },
            'Community': {
                'B2': { 'Data': { 'Lectures': [{ name: 'محاضرة B2-1', url: 'files/community/B2/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B2', url: 'files/community/B2/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B2 2024', url: 'files/community/B2/PastExams/exam2024.pdf' }] },
                'B3': { 'Data': { 'Lectures': [{ name: 'محاضرة B3-1', url: 'files/community/B3/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B3', url: 'files/community/B3/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B3 2024', url: 'files/community/B3/PastExams/exam2024.pdf' }] },
                'B4': { 'Data': { 'Lectures': [{ name: 'محاضرة B4-1', url: 'files/community/B4/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B4', url: 'files/community/B4/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B4 2024', url: 'files/community/B4/PastExams/exam2024.pdf' }] },
                'B5': { 'Data': { 'Lectures': [{ name: 'محاضرة B5-1', url: 'files/community/B5/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B5', url: 'files/community/B5/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B5 2024', url: 'files/community/B5/PastExams/exam2024.pdf' }] },
            },
            'Family': {
                'B2': { 'Data': { 'Lectures': [{ name: 'محاضرة B2-1', url: 'files/family/B2/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B2', url: 'files/family/B2/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B2 2024', url: 'files/family/B2/PastExams/exam2024.pdf' }] },
                'B3': { 'Data': { 'Lectures': [{ name: 'محاضرة B3-1', url: 'files/family/B3/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B3', url: 'files/family/B3/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B3 2024', url: 'files/family/B3/PastExams/exam2024.pdf' }] },
                'B4': { 'Data': { 'Lectures': [{ name: 'محاضرة B4-1', url: 'files/family/B4/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B4', url: 'files/family/B4/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B4 2024', url: 'files/family/B4/PastExams/exam2024.pdf' }] },
                'B5': { 'Data': { 'Lectures': [{ name: 'محاضرة B5-1', url: 'files/family/B5/Lectures/lec1.pdf' }], 'Prelabs': [] }, 'From Doctor': [{ name: 'ملاحظات الدكتور - B5', url: 'files/family/B5/FromDoctor/notes.pdf' }], 'Past Exams': [{ name: 'امتحان B5 2024', url: 'files/family/B5/PastExams/exam2024.pdf' }] },
            }
        };

        Object.keys(subjectFiles).forEach(sub => {
            Object.keys(subjectFiles[sub]).forEach(block => {
                const groups=subjectFiles[sub][block];
                if(groups.Data)for(const category of ['Lectures','Prelabs','Book','Records'])groups.Data[category]=[];
                for(const category of ['From Doctor','Past Exams','Question Bank'])if(Array.isArray(groups[category]))groups[category]=[];
                if (!subjectFiles[sub][block]['Question Bank']) {
                    subjectFiles[sub][block]['Question Bank'] = [];
                }
            });
        });

        const portfolioFiles = {
            'B2': { 'general_empty': { name: 'P2 Empty', url: '2th-e.pdf' }, 'general_filled': { name: 'P2 Filled', url: '2th-f.pdf' }, 'formative_unsolved': [{ name: 'F2 Unsolved', url: 'f2-u.pdf' }], 'formative_solved': [{ name: 'F2 Solved', url: 'f2-s.pdf' }], 'incision': [{ name: 'Incision B2', url: 'ia-b2.pdf' }] },
            'B3': { 'general_empty': { name: 'P3 Empty', url: '2th-e.pdf' }, 'general_filled': { name: 'P3 filled', url: '3th-f.pdf' }, 'formative_unsolved': [{ name: 'F3 Unsolved', url: 'f3-u.pdf' }], 'formative_solved': [{ name: 'F3 Solved', url: 'f3-s.pdf' }], 'incision': [{ name: 'Incision B3', url: 'ia-b3.pdf' }] },
            'B4': { 'general_empty': { name: 'P4 Empty', url: '2th-e.pdf' }, 'general_filled': { name: 'P4 Filled', url: '4th-f.pdf' }, 'formative_unsolved': [{ name: 'F4 Unsolved', url: 'f4-u.pdf' }], 'formative_solved': [{ name: 'F4 Solved', url: 'f4-s.pdf' }], 'incision': [{ name: 'Incision B4', url: 'ia-b4.pdf' }] },
            'B5': { 'general_empty': { name: 'P5 Empty', url: '2th-e.pdf' }, 'general_filled': { name: 'P5 Filled', url: '5th-f.pdf' }, 'formative_unsolved': [{ name: 'F5 Unsolved', url: 'f5-u.pdf' }], 'formative_solved': [{ name: 'F5 Solved', url: 'f5-s.pdf' }], 'incision': [{ name: 'Incision B5', url: 'ia-b5.pdf' }] },
        };

        const blockStatusLabels = {
            'completed': { icon: 'fa-check', text: 'مكتمل' },
            'in-progress': { icon: 'fa-hourglass-half', text: 'قيد التقدم' },
            'not-started': { icon: 'fa-lock', text: 'لم يبدأ' }
        };
        const coreSubjects = [
            { id: "anatomy", name: "Anatomy", cover: "anatomy-cover.jpg", fallbackIcon: "fa-bone" },
            { id: "biochemistry", name: "Biochemistry", cover: "biochemistry-cover.jpg", fallbackIcon: "fa-dna" },
            { id: "parasitology", name: "Parasitology", cover: "parasitology-cover.jpg", fallbackIcon: "fa-bug" },
            { id: "pathology", name: "Pathology", cover: "pathology-cover.jpg", fallbackIcon: "fa-vial-virus" },
            { id: "physiology", name: "Physiology", cover: "physiology-cover.jpg", fallbackIcon: "fa-heart-pulse" },
            { id: "pharmacology", name: "Pharmacology", cover: "pharmacology-cover.jpg", fallbackIcon: "fa-capsules" },
            { id: "microbiology", name: "Microbiology", cover: "microbiology-cover.jpg", fallbackIcon: "fa-virus" },
            { id: "histology", name: "Histology", cover: "histology-cover.jpg", fallbackIcon: "fa-microscope" },
            { id: "community", name: "Community", cover: "community-cover.jpg", fallbackIcon: "fa-users" },
            { id: "family", name: "Family", cover: "family-cover.jpg", fallbackIcon: "fa-people-group" }
        ];
        const bSubtitles = { 2: "CVS", 3: "Endocrine & Reproductive", 4: "Respiratory", 5: "Psychology & Behavior Sciences" };

        let currentSubject = "";
        let currentSubjectModal = { subject: '', b: '', type: '', subType: '' };
        let currentPortfolioBlock = null;

        function getUserKey() {
            try {
                const u = JSON.parse(localStorage.getItem('nova_active_user') || 'null');
                if (u && u.supabaseId) return String(u.supabaseId);
            } catch (e) {}
            return 'guest';
        }
        function readMedixScopedLegacy(base) {
            const user = getUserKey();
            if (user === 'guest') return null;
            const key = base + ':' + user;
            const scoped = localStorage.getItem(key);
            if (scoped !== null) return scoped;
            const legacy = localStorage.getItem(base);
            const owner = localStorage.getItem('medix_legacy_storage_owner');
            if (legacy !== null && (!owner || owner === user)) {
                localStorage.setItem('medix_legacy_storage_owner', user);
                localStorage.setItem(key, legacy);
                localStorage.removeItem(base);
                return legacy;
            }
            return null;
        }

        function getFileStatusMap() {
            try {
                const all = JSON.parse(localStorage.getItem('nova_file_status') || '{}');
                return all[getUserKey()] || {};
            } catch (e) { return {}; }
        }
        function saveFileStatusMap(map) {
            let all = {};
            try { all = JSON.parse(localStorage.getItem('nova_file_status') || '{}'); } catch (e) {}
            all[getUserKey()] = map;
            localStorage.setItem('nova_file_status', JSON.stringify(all));
        }
        function getProgressMetadata(url) {
            for (const [subject, blocks] of Object.entries(subjectFiles || {})) {
                for (const [blockCode, block] of Object.entries(blocks || {})) {
                    const groups = [block?.Data?.Lectures, block?.Data?.Prelabs, block?.Data?.Book, block?.['Summary'], block?.['Prelab Summary'], block?.['Lecture Records'], block?.['Prelab Records'], block?.['From Doctor'], block?.['Past Exams'], block?.['Question Bank']];
                    for (const files of groups) {
                        const file = (files || []).find(item => item?.url === url);
                        if (file) return { subject_name: subject, block_code: blockCode, resource_title: file.name || file.title || url };
                    }
                }
            }
            return { subject_name: '', block_code: '', resource_title: String(url).split('/').pop() || 'مورد دراسي' };
        }
        function getFileStatus(url) {
            const m = getFileStatusMap();
            const s = m[url];
            return { memorized: !!(s && s.memorized), reviewed: !!(s && s.reviewed) };
        }
        function toggleFileStatus(url, field, event) {
            if (event) { event.preventDefault(); event.stopPropagation(); }
            const map = getFileStatusMap();
            const cur = map[url] || { memorized: false, reviewed: false };
            cur[field] = !cur[field];
            map[url] = cur;
            saveFileStatusMap(map);
            persistStudentProgress(url, cur);
            if (typeof medixLogActivity === 'function') medixLogActivity(field, {url,active:cur[field]});
            if (currentSubjectModal.subject && document.getElementById('dynamicSubjectModal')) refreshSubjectModal();
            updatePdfStatusButtons();
            updateAudioStatusButtons();
            refreshBlockCards();
            updateDashboardStats();
        }
        function collectBlockFiles(subjectName, blockKey) {
            const data = subjectFiles[subjectName] && subjectFiles[subjectName][blockKey];
            if (!data) return [];
            const out = [];
            const d = data['Data'] || {};
            const addFiles = files => {
                if (Array.isArray(files)) files.forEach(file => {
                    if (file && typeof file.url === 'string' && file.url) out.push(file);
                });
            };
            ['Lectures', 'Prelabs', 'Book'].forEach(k => addFiles(d[k]));
            ['Summary', 'Prelab Summary', 'Lecture Records', 'Prelab Records', 'From Doctor', 'Past Exams', 'Question Bank'].forEach(k => addFiles(data[k]));
            return out;
        }
        function computeBlockStats(subjectName, blockNum) {
            const blockKey = 'B' + blockNum;
            const data = subjectFiles[subjectName] && subjectFiles[subjectName][blockKey];
            const d = (data && data['Data']) || {};
            const count = files => Array.isArray(files) ? files.filter(f => f && typeof f.url === 'string' && f.url).length : 0;
            const base = {
                lectures: count(d['Lectures']),
                prelabs: count(d['Prelabs']),
                books: count(d['Book']),
                records: count(d['Records']) + count(data?.['Lecture Records']) + count(data?.['Prelab Records']),
                pastExams: count(data?.['Past Exams']),
                doctor: count(data?.['From Doctor']),
                questionBank: count(data?.['Question Bank']),
                memorized: 0, reviewed: 0, total: 0, progress: 0, status: 'not-started'
            };
            const files = collectBlockFiles(subjectName, blockKey);
            const map = getFileStatusMap();
            files.forEach(f => {
                const s = window.medixStatusFromMap?.(map,f.url) || map[f.url];
                if (s && s.memorized) base.memorized++;
                if (s && s.reviewed) base.reviewed++;
            });
            base.total = files.length;
            base.progress = files.length ? Math.round(((base.memorized + base.reviewed) / (files.length * 2)) * 100) : 0;
            if (base.progress >= 100) base.status = 'completed';
            else if (base.progress > 0) base.status = 'in-progress';
            return base;
        }
        function computeOverallStats() {
            let totalFiles = 0, memorized = 0, reviewed = 0;
            const map = getFileStatusMap();
            Object.keys(subjectFiles).forEach(sub => {
                ['B2', 'B3', 'B4', 'B5'].forEach(b => {
                    collectBlockFiles(sub, b).forEach(f => {
                        totalFiles++;
                        const s = window.medixStatusFromMap?.(map,f.url) || map[f.url];
                        if (s && s.memorized) memorized++;
                        if (s && s.reviewed) reviewed++;
                    });
                });
            });
            const progress = totalFiles ? Math.round(((memorized + reviewed) / (totalFiles * 2)) * 100) : 0;
            return { totalFiles, memorized, reviewed, progress };
        }
        function updateDashboardStats() {
            const s = computeOverallStats();
            const p = document.getElementById('dashStatProgress');
            if (p) p.innerText = s.progress + '%';
            const m = document.getElementById('dashStatMemorized');
            if (m) m.innerText = s.memorized + '/' + s.totalFiles;
        }
        function computeSubjectProgress(subjectName) {
            const map = getFileStatusMap();
            const files = ['B2','B3','B4','B5'].filter(mxBlockCanOpen)
                .flatMap(block => collectBlockFiles(subjectName, block));
            const done = files.reduce((sum, file) => {
                const status = window.medixStatusFromMap?.(map, file.url) || map[file.url];
                return sum + Number(!!status?.memorized) + Number(!!status?.reviewed);
            }, 0);
            return files.length ? Math.round(done / (files.length * 2) * 100) : 0;
        }
        function rpZEAWYtiB6bJ16NuLbGCc6CZ6jJdKfb63() {
            document.querySelectorAll('#coreGrid [data-medix-subject]').forEach(card => {
                const progress = computeSubjectProgress(card.dataset.medixSubject);
                const label = card.querySelector('.medix-subject-meta b');
                const bar = card.querySelector('.medix-subject-track > span');
                if (label) label.textContent = progress + '%';
                if (bar) bar.style.width = progress + '%';
            });
        }
        function refreshBlockCards() {
            rpZEAWYtiB6bJ16NuLbGCc6CZ6jJdKfb63();
            const container = document.getElementById('subjectBlocksContainer');
            if (!container || !currentSubject) return;
            const cards = container.querySelectorAll('.block-dash-card');
            if (!cards.length) return;
            cards.forEach((card, idx) => {
                if(card.classList.contains('mx-block-locked'))return;
                const st = computeBlockStats(currentSubject, Number(card.dataset.blockCode?.slice(1))||idx+2);
                const fill = card.querySelector('.bd-progress-fill');
                if (fill) {
                    fill.dataset.target = st.progress;
                    fill.style.width = st.progress + '%';
                    fill.className = 'bd-progress-fill ' + (st.status === 'completed' ? 'completed' : (st.status === 'not-started' ? 'not-started' : ''));
                }
                const meta = card.querySelector('.bd-progress-meta');
                if (meta) meta.innerHTML = `<span>ذاكرته ${st.memorized}/${st.total} · مراجعة ${st.reviewed}/${st.total}</span><strong>${st.progress}%</strong>`;
                const badge = card.querySelector('.bd-status');
                if (badge) {
                    const info = blockStatusLabels[st.status];
                    badge.className = 'bd-status ' + st.status;
                    badge.innerHTML = `<i class="fa-solid ${info.icon}"></i> ${info.text}`;
                }
                const vals = card.querySelectorAll('.bd-stat-value');
                if (vals.length >= 6) {
                    vals[0].innerText = st.lectures;
                    vals[1].innerText = st.prelabs;
                    vals[2].innerText = st.books;
                    vals[3].innerText = st.records;
                    vals[4].innerText = st.pastExams;
                    vals[5].innerText = st.doctor;
                }
            });
        }
        function updatePdfStatusButtons() {
            if (!pdfCurrentFile) return;
            const st = getFileStatus(pdfCurrentFile.url);
            const mb = document.getElementById('pdfMemBtn');
            const rb = document.getElementById('pdfRevBtn');
            if (mb) { mb.classList.toggle('active', st.memorized); mb.querySelector('i').className = (st.memorized ? 'fa-solid' : 'fa-regular') + ' fa-square-check'; }
            if (rb) { rb.classList.toggle('active', st.reviewed); rb.querySelector('i').className = (st.reviewed ? 'fa-solid' : 'fa-regular') + ' fa-square-check'; }
        }
        function pdfToggleStatus(field) { if (!pdfCurrentFile) return; toggleFileStatus(pdfCurrentFile.url, field); }
        function updateAudioStatusButtons() {
            if (!audioEl || !audioEl.src) return;
            const st = getFileStatus(medixCurrentAudioDownload?.url || audioEl.src);
            const mb = document.getElementById('audioMemBtn');
            const rb = document.getElementById('audioRevBtn');
            if (mb) { mb.classList.toggle('active', st.memorized); mb.querySelector('i').className = (st.memorized ? 'fa-solid' : 'fa-regular') + ' fa-square-check'; }
            if (rb) { rb.classList.toggle('active', st.reviewed); rb.querySelector('i').className = (st.reviewed ? 'fa-solid' : 'fa-regular') + ' fa-square-check'; }
        }
        function audioToggleStatus(field) { if (!audioEl || !audioEl.src) return; toggleFileStatus(medixCurrentAudioDownload?.url || audioEl.src, field); }

        function getAppointments() {
            try { const all = JSON.parse(localStorage.getItem('nova_appointments') || '{}'); return all[getUserKey()] || []; } catch (e) { return []; }
        }
        function saveAppointments(arr) {
            let all = {};
            try { all = JSON.parse(localStorage.getItem('nova_appointments') || '{}'); } catch (e) {}
            all[getUserKey()] = arr;
            localStorage.setItem('nova_appointments', JSON.stringify(all));
            if (typeof medixLocalToolsChanged === 'function') medixLocalToolsChanged();
        }
        function initAppointmentFields() {
            const field = id => document.getElementById('appt' + id);
            if (!field('Day')) return;
            const months = ['يناير','فبراير','مارس','أبريل','مايو','يونيو','يوليو','أغسطس','سبتمبر','أكتوبر','نوفمبر','ديسمبر'];
            const fill = (select, values, label) => {
                select.replaceChildren(...values.map(n => new Option(label(n), String(n))));
            };
            const range = (first, last) => Array.from({ length: last - first + 1 }, (_, i) => first + i);
            const next = new Date(Math.ceil((Date.now() + 60000) / 300000) * 300000);
            const year = field('Year'), month = field('Month'), day = field('Day');
            fill(year, range(new Date().getFullYear(), new Date().getFullYear() + 5), String);
            fill(month, range(1, 12), n => months[n - 1]);
            fill(field('Hour'), range(1, 12), n => String(n).padStart(2, '0'));
            fill(field('Minute'), range(0, 59), n => String(n).padStart(2, '0'));
            year.value = String(next.getFullYear());
            month.value = String(next.getMonth() + 1);
            function updateDays(preferred) {
                const count = new Date(Number(year.value), Number(month.value), 0).getDate();
                fill(day, range(1, count), n => String(n).padStart(2, '0'));
                day.value = String(Math.min(preferred || 1, count));
            }
            updateDays(next.getDate());
            year.addEventListener('change', () => updateDays(Number(day.value)));
            month.addEventListener('change', () => updateDays(Number(day.value)));
            field('Hour').value = String(next.getHours() % 12 || 12);
            field('Minute').value = String(next.getMinutes());
            field('Period').value = next.getHours() < 12 ? 'am' : 'pm';
        }
        function selectedAppointmentTime() {
            const value = id => document.getElementById('appt' + id).value;
            const y = Number(value('Year')), m = Number(value('Month')), d = Number(value('Day'));
            const h = Number(value('Hour')), minute = Number(value('Minute')), period = value('Period');
            if (!y || !m || !d || h < 1 || h > 12 || !value('Minute') || !['am','pm'].includes(period)) return NaN;
            const hour = h % 12 + (period === 'pm' ? 12 : 0);
            const date = new Date(y, m - 1, d, hour, minute, 0, 0);
            if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d ||
                date.getHours() !== hour || date.getMinutes() !== minute) return NaN;
            return date.getTime();
        }
        let editingAppointmentId = null;
        function appointmentId() { return 'appt_' + Date.now() + '_' + Math.random().toString(36).slice(2,9); }
        function setAppointmentFields(date) {
            const field = id => document.getElementById('appt' + id);
            const year = String(date.getFullYear());
            if (![...field('Year').options].some(o => o.value === year)) field('Year').add(new Option(year, year));
            field('Year').value = year;
            field('Month').value = String(date.getMonth() + 1);
            field('Month').dispatchEvent(new Event('change'));
            field('Day').value = String(date.getDate());
            field('Hour').value = String(date.getHours() % 12 || 12);
            field('Minute').value = String(date.getMinutes());
            field('Period').value = date.getHours() < 12 ? 'am' : 'pm';
        }
        function cancelAppointmentEdit() {
            editingAppointmentId = null;
            document.getElementById('apptTitle').value = '';
            document.getElementById('apptRepeat').value = 'none';
            document.getElementById('apptCancelEdit').hidden = true;
            document.querySelector('#apptForm button[type="submit"]').innerHTML = '<i class="fa-solid fa-plus"></i> إضافة موعد';
            document.getElementById('apptFormStatus').textContent = '';
        }
        function editAppointment(id) {
            const item = getAppointments().find(a => a.id === id);
            if (!item) return;
            editingAppointmentId = id;
            document.getElementById('apptTitle').value = item.title;
            document.getElementById('apptRepeat').value = item.repeat || 'none';
            setAppointmentFields(new Date(item.dateTime));
            document.getElementById('apptCancelEdit').hidden = false;
            document.querySelector('#apptForm button[type="submit"]').textContent = 'حفظ التعديل';
            document.getElementById('apptFormStatus').textContent = 'عدّل بيانات الموعد ثم احفظ.';
            document.getElementById('apptTitle').focus();
        }
        function nextAppointmentOccurrence(item, now) {
            if (!['daily','weekly'].includes(item.repeat)) return null;
            const next = new Date(item.dateTime);
            const days = item.repeat === 'daily' ? 1 : 7;
            // Calendar dates preserve the chosen local hour through daylight-saving changes.
            let count = 0;
            while (next.getTime() <= now && count++ < 100000) next.setDate(next.getDate() + days);
            if (!Number.isFinite(next.getTime()) || next.getTime() <= now) return null;
            return { ...item, dateTime: next.getTime() };
        }
        function alarmHistoryKey() { return 'medix_alarm_history:' + getUserKey(); }
        function getAlarmHistory() {
            try { const rows = JSON.parse(localStorage.getItem(alarmHistoryKey()) || '[]'); return Array.isArray(rows) ? rows : []; }
            catch (e) { return []; }
        }
        function recordAlarmHistory(item, state) {
            const rows = getAlarmHistory();
            const index = rows.findIndex(r => r.id === item.id);
            const row = { id: item.id, title: item.title, dateTime: item.dateTime || Date.now(), state };
            if (index < 0) rows.unshift(row); else rows[index] = { ...rows[index], state };
            try { localStorage.setItem(alarmHistoryKey(), JSON.stringify(rows.slice(0,200))); } catch (e) {}
            renderAlarmHistory();
        }
        function renderAlarmHistory() {
            const list = document.getElementById('apptHistory');
            if (!list) return;
            const labels = { ringing: 'يرن الآن', stopped: 'تم الإيقاف', snoozed: 'تم التأجيل' };
            const rows = getAlarmHistory();
            list.replaceChildren();
            if (!rows.length) { const li = document.createElement('li'); li.textContent = 'لا توجد تنبيهات سابقة.'; list.append(li); return; }
            rows.forEach(row => {
                const li = document.createElement('li'); li.className = 'appt-item';
                li.textContent = (row.title || 'موعد') + ' · ' + new Date(row.dateTime).toLocaleString('ar-EG') + ' · ' + (labels[row.state] || '');
                list.append(li);
            });
        }
        initAppointmentFields();
        function addAppointment() {
            const title = document.getElementById('apptTitle').value.trim();
            const status = document.getElementById('apptFormStatus');
            const dt = selectedAppointmentTime();
            if (!title) { status.textContent = 'اكتب عنوان الموعد أولاً.'; return; }
            if (!Number.isFinite(dt)) { status.textContent = 'اختار تاريخ ووقت صحيحين.'; return; }
            if (dt <= Date.now()) { status.textContent = 'اختار موعداً في المستقبل.'; return; }
            const list = getAppointments();
            const repeat = document.getElementById('apptRepeat').value;
            const item = { id: editingAppointmentId || appointmentId(), title, dateTime: dt, repeat };
            const wasEditing = !!editingAppointmentId;
            const index = list.findIndex(a => a.id === editingAppointmentId);
            if (index >= 0) list[index] = item; else list.push(item);
            list.sort((a,b) => a.dateTime - b.dateTime);
            saveAppointments(list);
            cancelAppointmentEdit();
            status.textContent = wasEditing ? 'تم حفظ تعديل الموعد.' : 'تمت إضافة الموعد بنجاح.';
            renderAppointments();
            startAppointmentsCountdown();
            updateDashExamCard();
        }
        function removeAppointment(id) {
            if (editingAppointmentId === id) cancelAppointmentEdit();
            const list = getAppointments().filter(a => a.id !== id);
            saveAppointments(list);
            renderAppointments();
            startAppointmentsCountdown();
            updateDashExamCard();
        }
        function renderAppointments() {
            const list = getAppointments();
            const ul = document.getElementById('apptList');
            if (!ul) return;
            if (list.length === 0) {
                ul.innerHTML = '<li style="text-align:center; color:var(--beige-light); opacity:0.6; font-size:0.85rem; padding:1rem; font-family:var(--font-ui);">لا توجد مواعيد. أضف موعداً من الأعلى.</li>';
                return;
            }
            const now = Date.now();
            const nextAppt = list.find(a => a.dateTime > now);
            const nearestId = nextAppt ? nextAppt.id : null;
            ul.innerHTML = list.map(a => {
                const d = new Date(a.dateTime);
                const dateStr = d.toLocaleDateString('ar-EG', { year:'numeric', month:'long', day:'numeric' });
                const timeStr = d.toLocaleTimeString('ar-EG', { hour:'2-digit', minute:'2-digit' });
                const isPast = a.dateTime <= now;
                const isNearest = a.id === nearestId;
                const icon = isPast ? 'fa-check-circle' : (isNearest ? 'fa-bell' : 'fa-calendar-day');
                const suffix = isNearest ? ' • التالي' : (isPast ? ' • انتهى' : '');
                return `<li class="appt-item ${isPast ? 'past' : ''} ${isNearest ? 'nearest' : ''}">
                    <i class="fa-solid ${icon} appt-item-icon"></i>
                    <div class="appt-item-info">
                        <div class="appt-item-title">${escapeHtml(a.title)}${suffix}</div>
                        <div class="appt-item-time">${dateStr} — ${timeStr}</div>
                    </div>
                    <span class="appt-item-time">${a.repeat === 'daily' ? 'يومياً' : a.repeat === 'weekly' ? 'أسبوعياً' : ''}</span>
                    <button class="appt-item-remove" data-action="edit" data-id="${escapeHtml(a.id)}" title="تعديل" aria-label="تعديل الموعد"><i class="fa-solid fa-pen"></i></button>
                    <button class="appt-item-remove" data-action="remove" data-id="${escapeHtml(a.id)}" title="حذف" aria-label="حذف الموعد"><i class="fa-solid fa-trash"></i></button>
                </li>`;
            }).join('');
            ul.onclick = event => {
                const button = event.target.closest('button[data-action]');
                if (!button || !ul.contains(button)) return;
                if (button.dataset.action === 'edit') editAppointment(button.dataset.id);
                else removeAppointment(button.dataset.id);
            };
        }

        function startAppointmentsCountdown() {
            if (window._apptInterval) clearInterval(window._apptInterval);
            loadAlarmPreferences();
            renderAlarmHistory();

            function tick() {
                const now = Date.now();
                let list = getAppointments();

                const due = list.filter(a => a.dateTime <= now);
                if (due.length > 0) {
                    const occurrences = due.map(a => ({ id: a.id + '@' + a.dateTime, title: a.title, dateTime: a.dateTime }));
                    list = list.filter(a => a.dateTime > now);
                    due.forEach(a => {
                        const next = nextAppointmentOccurrence(a, now);
                        if (next) list.push(next);
                    });
                    list.sort((a,b) => a.dateTime - b.dateTime);
                    saveAppointments(list);
                    occurrences.forEach(a => {
                        recordAlarmHistory(a, 'ringing');
                        if (window.novaToast) window.novaToast('حان موعد: ' + a.title, 'warn', 9000);
                    });
                    ringAppointmentPulse(occurrences);
                    renderAppointments();
                    updateDashExamCard();
                }

                const next = list.find(a => a.dateTime > now);
                const cdDays = document.getElementById('cdDays');
                const cdHours = document.getElementById('cdHours');
                const cdMinutes = document.getElementById('cdMinutes');
                const cdSeconds = document.getElementById('cdSeconds');
                const label = document.getElementById('nextApptLabel');
                if (!next) {
                    if (cdDays) cdDays.innerText = '00';
                    if (cdHours) cdHours.innerText = '00';
                    if (cdMinutes) cdMinutes.innerText = '00';
                    if (cdSeconds) cdSeconds.innerText = '00';
                    if (label) label.innerText = list.length ? 'انتهت كل المواعيد' : 'لا توجد مواعيد — أضف موعداً';
                    return;
                }
                const diff = next.dateTime - now;
                const d = Math.floor(diff / 86400000);
                const h = Math.floor((diff % 86400000) / 3600000);
                const m = Math.floor((diff % 3600000) / 60000);
                const s = Math.floor((diff % 60000) / 1000);
                if (cdDays) cdDays.innerText = String(d).padStart(2,'0');
                if (cdHours) cdHours.innerText = String(h).padStart(2,'0');
                if (cdMinutes) cdMinutes.innerText = String(m).padStart(2,'0');
                if (cdSeconds) cdSeconds.innerText = String(s).padStart(2,'0');
                if (label) label.innerText = 'الموعد القادم: ' + next.title;
            }
            syncAppointmentPulse();
            tick();
            window._apptInterval = setInterval(tick, 1000);
        }

        function updateDashExamCard() {
            const el = document.getElementById('dashExamValue');
            if (!el) return;
            const list = getAppointments();
            const now = Date.now();
            const next = list.find(a => a.dateTime > now);
            if (!next) { el.innerText = '—'; return; }
            const diff = next.dateTime - now;
            const days = Math.floor(diff / 86400000);
            const hours = Math.floor((diff % 86400000) / 3600000);
            if (days > 0) el.innerText = `بعد ${days} يوم`;
            else if (hours > 0) el.innerText = `بعد ${hours} ساعة`;
            else el.innerText = `بعد ${Math.floor(diff / 60000)} دقيقة`;
        }

        function loadDashTasks() {
            try { const all = JSON.parse(localStorage.getItem('nova_dash_tasks_v2') || '{}'); return all[getUserKey()] || []; } catch (e) { return []; }
        }
        function saveDashTasks(tasks) {
            let all = {};
            try { all = JSON.parse(localStorage.getItem('nova_dash_tasks_v2') || '{}'); } catch (e) {}
            all[getUserKey()] = tasks;
            localStorage.setItem('nova_dash_tasks_v2', JSON.stringify(all));
        }
        function addDashTask() {
            const input = document.getElementById('dashTaskInput');
            const text = input.value.trim();
            if (!text) return;
            const tasks = loadDashTasks();
            tasks.push({ id: 'dt_' + Date.now() + '_' + Math.random().toString(36).slice(2,7), text, done: false });
            saveDashTasks(tasks);
            input.value = '';
            renderDashTasks();
        }
        function deleteDashTask(id) {
            const tasks = loadDashTasks().filter(t => t.id !== id);
            saveDashTasks(tasks);
            renderDashTasks();
        }
        function toggleDashTask(id) {
            const tasks = loadDashTasks();
            const t = tasks.find(x => x.id === id);
            if (!t) return;
            t.done = !t.done;
            saveDashTasks(tasks);
            renderDashTasks();
        }
        function renderDashTasks() {
            const wrap = document.getElementById('dashTaskList');
            if (!wrap) return;
            const tasks = loadDashTasks();
            if (tasks.length === 0) {
                wrap.innerHTML = '<div class="dash-empty-msg">لا توجد مهام. أضف مهمة من الأعلى.</div>';
            } else {
                wrap.innerHTML = tasks.map(t => `
                    <div class="dash-task ${t.done ? 'done' : ''}" onclick="toggleDashTask('${t.id}')">
                        <div class="dash-task-check"><i class="fa-solid fa-check"></i></div>
                        <div class="dash-task-text">${escapeHtml(t.text)}</div>
                        <button class="dash-task-delete" onclick="event.stopPropagation(); deleteDashTask('${t.id}')" title="حذف"><i class="fa-solid fa-xmark"></i></button>
                    </div>`).join('');
            }
            const el = document.getElementById('dashTasksDone');
            if (el) el.innerText = `${tasks.filter(t => t.done).length}/${tasks.length}`;
        }

        function setLastOpened(file) {
            const data = { ...file, storagePath:medixDownloadSources.get(file.url)||file.storagePath||'', timestamp: Date.now() };
            localStorage.setItem('nova_last_opened:'+getUserKey(), JSON.stringify(data));
            if (typeof recordMedixRecent === 'function') recordMedixRecent(data);
        }
        function getLastOpened() {
            try { const r = localStorage.getItem('nova_last_opened:'+getUserKey()); const item = r ? JSON.parse(r) : null; if(item?.storagePath)rememberMedixDownload(item.url,item.storagePath); return item && !/^B(?:1|6)$/i.test(item.block || '') ? item : null; } catch (e) { return null; }
        }
        function mxResumeLabel(file){
  if(file.storagePath)rememberMedixDownload(file.url,file.storagePath);
  if(file.fileType==='audio'||isAudioUrl(file.url)){
    const state=mxGetAudioState(file.url);
    return state?.position>0 ? 'من '+formatAudioTime(state.position) : '';
  }
  const pos=window.getMedixReadingPosition?.(file.url);
  return pos?.page ? 'صفحة '+pos.page+(pos.total?' من '+pos.total:'') : '';
}
function mxRefreshResume(){
  window.mxStudyPlan?.();
  if(document.getElementById('homeSection')?.classList.contains('active') && getUserKey()!=='guest'){
    renderDashboardLastOpened();
    renderMedixSmartDashboard();
  }
}
function renderDashboardLastOpened(){
            const card=document.getElementById('dashResumeLastFile');
            if(!card)return;
            const item=getLastOpened();
            if(!item?.url||!mxBlockCanOpen(item.block)||!mxResourceCanOpen(item.url)){card.hidden=true;return;}
            const name=document.getElementById('dashResumeLastFileName');
            const meta=document.getElementById('dashResumeLastFileMeta');
            if(name)name.textContent=item.name||'آخر ملف فتحته';
            if(meta)meta.textContent=[mxResumeLabel(item),item.subject,item.block,item.fileType==='audio'?'تسجيل صوتي':item.fileType==='pdf'?'ملف PDF':'ملف دراسي'].filter(Boolean).join(' · ');
            card.hidden=false;
        }
        function openLastOpenedFromDashboard(){
            const item=getLastOpened();if(!item?.url)return;
            if(!mxBlockCanOpen(item.block)||!mxResourceCanOpen(item.url))return;
            const {url,name='ملف دراسي',subject='',block='',type='',subType='',fileType='record'}=item;
            if(fileType==='audio'||isAudioUrl(url))openAudioPlayer(url,name,subject,block,type,subType);
            else if(fileType==='pdf')openPDFViewer(url,name,subject,block,type,subType);
            else if(fileType==='image')openMedixImage(url,name,subject,block,type,subType);
            else openNOVARecord(url,name,subject,block,type,subType);
        }
        function getSavedResources() {
            try { const r = readMedixScopedLegacy('nova_saved_resources'); const list=(r ? JSON.parse(r) : []).filter(item => !/^B(?:1|6)$/i.test(item.block || '')); list.forEach(item=>{if(item.storagePath)rememberMedixDownload(item.url,item.storagePath);}); return list; } catch (e) { return []; }
        }
        function saveResourcesList(arr) { localStorage.setItem('nova_saved_resources:' + getUserKey(), JSON.stringify(arr)); }
        function sameMedixResource(a,b){const p=medixDownloadSources.get(a),q=medixDownloadSources.get(b);return a===b||!!(p&&q&&p===q);}
        function isSaved(url) { return getSavedResources().some(r => sameMedixResource(r.url,url)); }
        function toggleSave(url, name, subject, block, type, subType, event, areaType) {
            if (event) { event.stopPropagation(); event.preventDefault(); }
            const list = getSavedResources();
            const idx = list.findIndex(r => sameMedixResource(r.url,url));
            if (idx >= 0) list.splice(idx, 1);
            else list.unshift({ url, name, subject, block, type, subType: subType || '', areaType: areaType || '', fileType: subType === 'Records' || ['Lecture Records','Prelab Records'].includes(type) ? 'record' : isAudioUrl(url) ? 'audio' : isMedixImageUrl(url) ? 'image' : 'pdf', storagePath: medixDownloadSources.get(url) || '', savedAt: Date.now() });
            saveResourcesList(list);
            if (currentSubjectModal.subject && document.getElementById('dynamicSubjectModal')) refreshSubjectModal();
            renderSavedSection();
            updatePdfBookmarkButton();
        }
        function removeSaved(url) {
            const list = getSavedResources().filter(r => r.url !== url);
            saveResourcesList(list);
            renderSavedSection();
        }
        function renderSavedSection() {
            const wrap=document.getElementById('savedContent'),countEl=document.getElementById('savedCount');
            if(!wrap)return;
            const list=getSavedResources().filter(item=>mxBlockCanOpen(item.block));
            if(countEl)countEl.innerText=list.length+' ملف';
            wrap.replaceChildren();
            if(!list.length){
                const empty=document.createElement('div');empty.className='saved-empty';
                empty.innerHTML='<i class="fa-regular fa-star"></i><h3 style="color:var(--beige-main);margin-bottom:.5rem;font-weight:700">لا توجد موارد محفوظة</h3><p style="font-size:.9rem">احفظ أي ملف من صفحة المادة وسيظهر هنا مرتبًا حسب القسم.</p>';
                wrap.append(empty);return;
            }
            const groups=new Map();
            for(const item of list){
                const key=item.areaType==='portfolio'?`البورتفوليو · ${item.block||item.subject||''}`:item.areaType==='extra_added'?'مواد تضاف للمجموع':item.areaType==='extra_unadded'?'مواد خارج المجموع':item.block?`المواد الأساسية · ${item.block}`:item.subject||'موارد أخرى';
                if(!groups.has(key))groups.set(key,[]);groups.get(key).push(item);
            }
            let groupIndex=0;
            for(const [title,items] of groups){
                const section=document.createElement('section');section.className='saved-group';section.style.setProperty('--saved-delay',`${groupIndex++*70}ms`);
                const head=document.createElement('div');head.className='saved-group-head';
                const heading=document.createElement('h3');heading.textContent=title;
                const total=document.createElement('span');total.className='saved-group-count';total.textContent=`${items.length} ${items.length===1?'ملف':'ملفات'}`;
                head.append(heading,total);section.append(head);
                const grid=document.createElement('div');grid.className='saved-grid';
                items.forEach((item,index)=>{
                    rememberMedixDownload(item.url,item.storagePath);
                    const isRecord=item.fileType==='record'||item.subType==='Records';
                    const isTelegram=isRecord&&isTelegramPostUrl(item.url);
                    const isAudio=!isRecord&&item.fileType==='audio';
                    const card=document.createElement('article');card.className='saved-item';card.style.setProperty('--saved-delay',`${index*35}ms`);
                    const top=document.createElement('div');top.className='saved-item-head';
                    const icon=document.createElement('div');icon.className='saved-item-icon';const glyph=document.createElement('i');glyph.className=isTelegram?'fa-brands fa-telegram':`fa-solid ${isAudio||isRecord?'fa-headphones':'fa-file-pdf'}`;icon.append(glyph);
                    const info=document.createElement('div');info.className='saved-item-info';const name=document.createElement('div');name.className='saved-item-title';name.textContent=item.name||'مورد محفوظ';const meta=document.createElement('div');meta.className='saved-item-meta';meta.textContent=[item.subject,item.block,item.subType||item.type].filter(Boolean).join(' · ');info.append(name,meta);top.append(icon,info);
                    const actions=document.createElement('div');actions.className='saved-item-actions';
                    const open=document.createElement('button');open.type='button';open.textContent=isRecord?'فتح التسجيل':isAudio?'تشغيل':'فتح الملف';open.onclick=()=>isRecord?openNOVARecord(item.url,item.name,item.subject,item.block,item.type,item.subType):isAudio?openAudioPlayer(item.url,item.name,item.subject,item.block,item.type,item.subType):openPDFViewer(item.url,item.name,item.subject,item.block,item.type,item.subType);actions.append(open);
                    if(!isTelegram) actions.insertAdjacentHTML('beforeend',medixDownloadLink(item.url,item.name));
                    const remove=document.createElement('button');remove.className='remove-btn';remove.textContent='إزالة';remove.onclick=()=>removeSaved(item.url);actions.append(remove);
                    card.append(top,actions);grid.append(card);
                });
                section.append(grid);wrap.append(section);
            }
        }        function openAudioPlayerFromSaved(u, n, s, b, t, st) { openAudioPlayer(dec(u), dec(n), dec(s), dec(b), dec(t), dec(st)); }
        function openPDFViewerFromSaved(u, n, s, b, t, st) { openPDFViewer(dec(u), dec(n), dec(s), dec(b), dec(t), dec(st)); }


        // MEDIX live audio spectrum visualizer (Web Audio API).
        let mxVisualizerContext=null,mxVisualizerSource=null,mxVisualizerAnalyser=null,mxVisualizerFrame=0,mxVisualizerData=null,mxVisualizerActive=false;
        function mxInitAudioVisualizer(media){
            const canvas=document.getElementById('audioVisualizerCanvas');
            if(!canvas||!media)return;
            // Universal safe playback path: never route the media element through
            // Web Audio. Some browser/OS combinations suspend AudioContext when
            // the tab is backgrounded or the screen locks, which can silence the
            // media element while its timeline continues. Keep native media output
            // on every device/browser; the visualizer remains in its idle display.
            mxVisualizerActive=false;
            mxDrawAudioVisualizerIdle();
        }
        let mxECGGridCanvas=null,mxECGGridKey='',mxECGSmoothEnergy=.10,mxECGSmoothBass=.10,mxECGLastFrame=0,mxECGLastTime=0;
        function mxPrepareECGGrid(w,h,dpr){
            const key=w+'x'+h+'@'+dpr;
            if(mxECGGridCanvas&&mxECGGridKey===key)return mxECGGridCanvas;
            const grid=document.createElement('canvas');grid.width=Math.round(w*dpr);grid.height=Math.round(h*dpr);
            const g=grid.getContext('2d');g.setTransform(dpr,0,0,dpr,0,0);
            g.strokeStyle='rgba(218,179,83,.055)';g.lineWidth=.55;
            for(let x=0;x<=w;x+=18){g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke();}
            for(let y=0;y<=h;y+=18){g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke();}
            g.strokeStyle='rgba(218,179,83,.10)';g.lineWidth=.75;
            for(let x=0;x<=w;x+=90){g.beginPath();g.moveTo(x,0);g.lineTo(x,h);g.stroke();}
            for(let y=0;y<=h;y+=90){g.beginPath();g.moveTo(0,y);g.lineTo(w,y);g.stroke();}
            mxECGGridCanvas=grid;mxECGGridKey=key;return grid;
        }
        function mxRenderECGVisualizer(canvas,energy=.10,bass=.10,active=false,now=performance.now()){
            if(!canvas)return;
            const ctx=canvas.getContext('2d');if(!ctx)return;
            const dpr=Math.min(window.devicePixelRatio||1,2),w=canvas.clientWidth,h=canvas.clientHeight;
            if(!w||!h)return;
            if(canvas.width!==Math.round(w*dpr)||canvas.height!==Math.round(h*dpr)){canvas.width=Math.round(w*dpr);canvas.height=Math.round(h*dpr);mxECGGridKey='';}
            ctx.setTransform(dpr,0,0,dpr,0,0);ctx.clearRect(0,0,w,h);
            const grid=mxPrepareECGGrid(w,h,dpr);ctx.drawImage(grid,0,0,w,h);
            const mid=h*.53;
            // Smooth loudness changes so the trace responds naturally without jitter.
            const targetEnergy=Math.max(.035,Math.min(.75,energy));
            const targetBass=Math.max(.03,Math.min(.8,bass));
            const smoothing=active?.075:.035;
            mxECGSmoothEnergy+=(targetEnergy-mxECGSmoothEnergy)*smoothing;
            mxECGSmoothBass+=(targetBass-mxECGSmoothBass)*smoothing;
            const period=w/(3.0+mxECGSmoothBass*.85);
            const amp=Math.min(h*.34,h*(.12+mxECGSmoothEnergy*.55))*(active?1:.22);
            // Deliberately slower sweep: a calm medical-monitor trace, not a fast equalizer.
            const shift=active?((now-mxECGLastTimeBase)*.012)%period:0;
            const ecg=x=>{
                const phase=((x+shift)%period)/period;
                const gauss=(at,width,height)=>height*Math.exp(-Math.pow((phase-at)/width,2));
                return gauss(.19,.055,.13)+gauss(.385,.018,-.16)+gauss(.415,.012,1.05)+gauss(.445,.022,-.28)+gauss(.69,.105,.31);
            };
            ctx.beginPath();
            for(let x=0;x<=w;x+=3){const y=mid-ecg(x)*amp;if(x===0)ctx.moveTo(x,y);else ctx.lineTo(x,y);}
            const gradient=ctx.createLinearGradient(0,mid,0,mid-amp);
            gradient.addColorStop(0,'#9c762e');gradient.addColorStop(.48,'#d7b65f');gradient.addColorStop(1,'#fff0b5');
            ctx.strokeStyle=gradient;ctx.lineWidth=2.1;ctx.lineJoin='round';ctx.lineCap='round';
            ctx.shadowColor='rgba(230,190,91,.42)';ctx.shadowBlur=active?5:2;ctx.stroke();ctx.shadowBlur=0;
            ctx.strokeStyle='rgba(235,211,151,.18)';ctx.lineWidth=.65;ctx.beginPath();ctx.moveTo(0,mid);ctx.lineTo(w,mid);ctx.stroke();
        }
        let mxECGLastTimeBase=performance.now();
        function mxDrawAudioVisualizerIdle(){
            const canvas=document.getElementById('audioVisualizerCanvas');
            if(!canvas)return;
            mxRenderECGVisualizer(canvas,.055,.045,false,performance.now());
        }
        function mxDrawAudioVisualizer(){
            if(mxVisualizerFrame)return;
            const canvas=document.getElementById('audioVisualizerCanvas');
            if(!canvas)return;
            // Decorative ECG waveform animation runs independently of audio output.
            // This deliberately avoids Web Audio / AudioContext so playback remains
            // native and reliable when Safari or another browser backgrounds the page.
            mxECGLastTimeBase=performance.now();
            mxECGLastFrame=0;
            const draw=now=>{
                if(!mxVisualizerActive||!document.getElementById('audioVisualizerCanvas')){
                    mxVisualizerFrame=0;
                    return;
                }
                mxVisualizerFrame=requestAnimationFrame(draw);
                if(now-mxECGLastFrame<32)return;
                mxECGLastFrame=now;
                const energy=.10+.035*(.5+.5*Math.sin(now/480));
                const bass=.075+.025*(.5+.5*Math.sin(now/760+1.1));
                mxRenderECGVisualizer(canvas,energy,bass,true,now);
            };
            mxVisualizerFrame=requestAnimationFrame(draw);
        }
        function mxStartAudioVisualizer(){
            mxVisualizerActive=true;
            mxDrawAudioVisualizer();
        }
        function mxStopAudioVisualizer(){
            mxVisualizerActive=false;
            if(mxVisualizerFrame){
                cancelAnimationFrame(mxVisualizerFrame);
                mxVisualizerFrame=0;
            }
            mxDrawAudioVisualizerIdle();
        }
        window.addEventListener('resize',()=>{if(!mxVisualizerActive)mxDrawAudioVisualizerIdle();});

        /* MEDIX_MEDIA_SESSION_BACKGROUND_AUDIO_V1
           Native browser media session controls for lock-screen / notification playback. */
        let mxMediaSessionLastPositionUpdate=0;
        function mxUpdateMediaSessionPosition(force=false){
            const ms=navigator.mediaSession;
            if(!ms||!audioEl||!Number.isFinite(audioEl.duration)||audioEl.duration<=0||!Number.isFinite(audioEl.currentTime))return;
            const now=Date.now();if(!force&&now-mxMediaSessionLastPositionUpdate<1000)return;
            mxMediaSessionLastPositionUpdate=now;
            try{ms.setPositionState({duration:audioEl.duration,playbackRate:audioEl.playbackRate||1,position:Math.min(audioEl.currentTime,audioEl.duration)});}catch(_){}
        }
        function mxUpdateMediaSessionState(){
            const ms=navigator.mediaSession;if(!ms||!audioEl)return;
            try{ms.playbackState=audioEl.ended?'none':audioEl.paused?'paused':'playing';}catch(_){}
            mxUpdateMediaSessionPosition(true);
        }
        function mxSetupMediaSession(name,subject){
            const ms=navigator.mediaSession;if(!ms)return;
            try{
                if('MediaMetadata'in window){
                    ms.metadata=new MediaMetadata({
                        title:String(name||'تسجيل MEDIX'),
                        artist:'MEDIX · '+String(subject||'Lecture Records'),
                        album:'MEDIX Learning Platform'
                    });
                }
                const handlers={
                    play:()=>{if(audioEl?.src)audioEl.play().catch(error=>console.warn('Lock-screen play was blocked:',error));},
                    pause:()=>{if(audioEl&&!audioEl.paused)audioEl.pause();},
                    stop:()=>{if(audioEl){audioEl.pause();mxSaveAudioPosition();}},
                    seekbackward:details=>{if(audioEl&&Number.isFinite(audioEl.duration)){audioEl.currentTime=Math.max(0,audioEl.currentTime-(details.seekOffset||15));mxSaveAudioPosition();}},
                    seekforward:details=>{if(audioEl&&Number.isFinite(audioEl.duration)){audioEl.currentTime=Math.min(audioEl.duration,audioEl.currentTime+(details.seekOffset||15));mxSaveAudioPosition();}},
                    seekto:details=>{if(audioEl&&Number.isFinite(audioEl.duration)&&Number.isFinite(details.seekTime)){audioEl.currentTime=Math.max(0,Math.min(audioEl.duration,details.seekTime));mxSaveAudioPosition();}}
                };
                Object.entries(handlers).forEach(([action,handler])=>{try{ms.setActionHandler(action,handler);}catch(_){}});
                mxUpdateMediaSessionState();
            }catch(error){console.debug('MEDIX media session unavailable:',error);}
        }
        function mxClearMediaSession(){
            const ms=navigator.mediaSession;if(!ms)return;
            try{ms.playbackState='none';ms.metadata=null;ms.setPositionState();}catch(_){}
        }

        let audioEl = null, mxAudioRequest=0, mxOfflineAudioUrl='';
        async function openAudioPlayer(url, name, subject, block, type, subType, event) {
            if(!mxBlockCanOpen(block)||!mxResourceCanOpen(url))return;
            if (event) { event.preventDefault(); event.stopPropagation(); }
            if(audioEl?.src)closeAudioPlayer(false);
            const modal = document.getElementById('audioPlayerModal');
            modal.style.display = 'flex';
            modal.querySelector('.audio-player-body').scrollTop = 0;
            modal.querySelector('.audio-modal-content').scrollTop = 0;
            document.getElementById('audioMiniPlayer')?.classList.remove('active');
            document.getElementById('audioTitle').innerText = name;
            document.getElementById('audioSubtitle').innerText = [subject, block, type, subType].filter(Boolean).join(' · ');
            audioEl = document.getElementById('novaAudioPlayer');
            // Set CORS mode before assigning the remote media URL so Web Audio can analyse it.
            audioEl.crossOrigin = 'anonymous';
            medixCurrentAudioDownload = {url,name,owner:getUserKey()};window.mxAudioBlock=block;
            mxSetupMediaSession(name,[subject,block,type,subType].filter(Boolean).join(' · '));
            const request=++mxAudioRequest;
            let driveRetries=0;
            audioEl.onerror=async()=>{
                if(!medixDownloadSources.get(url)?.startsWith('gdrive:')||request!==mxAudioRequest||driveRetries++>=2)return;
                const position=audioEl.currentTime||0;
                try{
                    const fresh=await window.mxFreshFileUrl(url);
                    if(request!==mxAudioRequest)return;
                    audioEl.addEventListener('loadedmetadata',()=>{
                        if(request!==mxAudioRequest)return;
                        audioEl.currentTime=Math.min(position,Number.isFinite(audioEl.duration)?audioEl.duration:position);
                        audioEl.play().catch(()=>{});
                    },{once:true});
                    audioEl.src=fresh;
                }catch(error){console.warn('تعذر تجديد رابط التسجيل',error);}
            };
            let target;
            try{
                const blob=!navigator.onLine?await window.medixOfflineBlob?.(url):null;
                target=blob?(mxOfflineAudioUrl=URL.createObjectURL(blob)):await window.mxFreshFileUrl(url);
            }catch(error){
                const blob=await window.medixOfflineBlob?.(url);
                if(!blob){if(request===mxAudioRequest){closeAudioPlayer();alert('تعذّر فتح التسجيل. حاول مرة تانية.')}console.warn(error);return;}
                target=mxOfflineAudioUrl=URL.createObjectURL(blob);
            }
            if(request!==mxAudioRequest||modal.style.display!=="flex")return;
            audioEl.src = target;
            mxInitAudioVisualizer(audioEl);
            audioEl.playbackRate = mxAudioSpeed || 1;
            mxInitAudioSpeedDial();
            mxRenderAudioSpeed();
            const savedAudioState=mxGetAudioState(url);
            const resumePosition=savedAudioState&&Number.isFinite(savedAudioState.position)?Math.max(0,savedAudioState.position):0;
            if(savedAudioState&&Number.isFinite(savedAudioState.playbackSpeed)){mxAudioSpeed=Math.max(.5,Math.min(3,savedAudioState.playbackSpeed));audioEl.playbackRate=mxAudioSpeed;mxRenderAudioSpeed();}
            mxAudioLoopState=savedAudioState?.loopAB&&Number.isFinite(savedAudioState.loopAB.a)&&Number.isFinite(savedAudioState.loopAB.b)?{a:savedAudioState.loopAB.a,b:savedAudioState.loopAB.b}:null;
            mxRenderAudioLoop();
            let silencePref='0';try{silencePref=localStorage.getItem(mxAudioSilenceKey())||'0';}catch(_){}
            const silenceToggle=document.getElementById('audioSilenceToggle');if(silenceToggle)silenceToggle.checked=silencePref==='1';mxAudioSilenceEnabled=silencePref==='1';
            document.getElementById('audioProgressFill').style.width = (audioEl.duration ? (audioEl.currentTime/audioEl.duration*100) : 0) + '%';
            document.getElementById('audioNoteInput').value='';
            mxRenderAudioNotes(url);
            mxUpdateAudioMini();
            document.getElementById('audioCurrentTime').innerText = '0:00';
            const syncDuration = () => {
                if (request !== mxAudioRequest) return;
                const duration = audioEl.duration;
                document.getElementById('audioDuration').textContent =
                    Number.isFinite(duration) && duration > 0 ? formatAudioTime(duration) : '--:--';
            };
            syncDuration();
            audioEl.ondurationchange = syncDuration;
            document.getElementById('audioPlayBtn').innerHTML = '<i class="fa-solid fa-play"></i>';
            audioEl.onloadedmetadata = () => {
                syncDuration();
                if(resumePosition>0&&Number.isFinite(audioEl.duration))audioEl.currentTime=Math.min(resumePosition,Math.max(0,audioEl.duration-.25));
                mxRenderAudioTimelineMarkers();mxUpdateAudioMini();
            };
            audioEl.ontimeupdate = () => {
                // Ignore late media events after the player has been unloaded.
                if(!audioEl.src)return;
                const pct = audioEl.duration ? (audioEl.currentTime / audioEl.duration) * 100 : 0;
                const fill=document.getElementById('audioProgressFill');
                if(fill)fill.style.width = pct + '%';
                const current=document.getElementById('audioCurrentTime');
                if(current)current.innerText = formatAudioTime(audioEl.currentTime);
                if(mxAudioLoopState&&audioEl.currentTime>=mxAudioLoopState.b-.04){audioEl.currentTime=mxAudioLoopState.a;}
                mxUpdateAudioMini();mxSaveAudioPosition();mxUpdateMediaSessionPosition();
                const stamp=document.getElementById('audioNoteTimestamp');if(stamp)stamp.textContent='عند '+formatAudioTime(audioEl.currentTime);
            };
            audioEl.onseeked=()=>{if(audioEl.src){mxSaveAudioPosition();mxUpdateAudioMini();}};
            audioEl.onended = () => { mxSaveAudioPosition();mxUpdateAudioMini();mxUpdateMediaSessionState(); document.getElementById('audioPlayBtn').innerHTML = '<i class="fa-solid fa-play"></i>'; mxStopAudioVisualizer(); };
            audioEl.onplay = () => { mxUpdateMediaSessionState();mxUpdateAudioMini();
                document.getElementById('audioPlayBtn').innerHTML = '<i class="fa-solid fa-pause"></i>';
                mxStartAudioVisualizer();
            };
            audioEl.onpause = () => { mxSaveAudioPosition();mxUpdateMediaSessionState();mxUpdateAudioMini();
                document.getElementById('audioPlayBtn').innerHTML = '<i class="fa-solid fa-play"></i>';
                mxStopAudioVisualizer();
            };
            audioEl.play().then(()=>mxStartAudioVisualizer()).catch(() => { document.getElementById('audioPlayBtn').innerHTML = '<i class="fa-solid fa-play"></i>'; mxStopAudioVisualizer(); });
            document.querySelectorAll('.audio-speed-btn').forEach((b, i) => b.classList.toggle('active', i === 0));
            setLastOpened({ url, name, subject, block, type, subType, fileType: 'audio' });
            updateAudioStatusButtons();
        }
        function closeAudioPlayer(refresh=true) {
            // Persist the exact playback position before unloading the media element.
            mxSaveAudioPosition();
            ++mxAudioRequest;
            if (audioEl) {
                audioEl.pause();
                mxSaveAudioPosition();
                audioEl.removeAttribute('src');
                audioEl.load();
            }
            mxClearMediaSession();
            mxStopAudioVisualizer();
            if(mxOfflineAudioUrl){URL.revokeObjectURL(mxOfflineAudioUrl);mxOfflineAudioUrl='';}
            document.getElementById('audioPlayerModal').style.display = 'none';
            document.getElementById('audioMiniPlayer')?.classList.remove('active');
            if(refresh&&medixCurrentAudioDownload?.owner===getUserKey())mxRefreshResume();
            medixCurrentAudioDownload=null;
        }
        function mxAudioKeyPart(value){let h=2166136261;const v=String(value||'');for(let i=0;i<v.length;i++){h^=v.charCodeAt(i);h=Math.imul(h,16777619);}return (h>>>0).toString(36)+'_'+v.length;}
        function mxAudioStateKey(url){return 'medix_audio_state:'+getUserKey()+':'+mxAudioKeyPart(medixResourceKey(url));}
        function mxGetAudioState(url){try{return JSON.parse(localStorage.getItem(mxAudioStateKey(url))||localStorage.getItem('medix_audio_state:'+getUserKey()+':'+mxAudioKeyPart(url))||'null')}catch(e){return null}}
        function mxSaveAudioPosition(){
            const url=medixCurrentAudioDownload?.url;
            if(!url||!audioEl?.src||!audioEl.readyState||medixCurrentAudioDownload.owner!==getUserKey()||getUserKey()==='guest')return;
            try{
                const old=mxGetAudioState(url)||{};
                const position=audioEl.ended?0:Number.isFinite(audioEl.currentTime)?Math.max(0,audioEl.currentTime):Number(old.position)||0;
                localStorage.setItem(mxAudioStateKey(url),JSON.stringify({...old,position,duration:Number(audioEl.duration)||old.duration||0,playbackSpeed:Number(audioEl.playbackRate)||1,loopAB:mxAudioLoopState||null,updatedAt:Date.now()}));
            }catch(e){}
        }
        window.addEventListener('pagehide',mxSaveAudioPosition);
        document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden')mxSaveAudioPosition();});
        function minimizeAudioPlayer(){if(!audioEl?.src)return closeAudioPlayer();mxSaveAudioPosition();document.getElementById('audioPlayerModal').style.display='none';document.getElementById('audioMiniPlayer').classList.add('active');mxUpdateAudioMini();mxRefreshResume();}
        function restoreAudioPlayer(){if(!audioEl||!audioEl.src)return;document.getElementById('audioMiniPlayer').classList.remove('active');document.getElementById('audioPlayerModal').style.display='flex';}
        function mxUpdateAudioMini(){const mini=document.getElementById('audioMiniPlayer');if(!mini||!audioEl?.src)return;document.getElementById('audioMiniTitle').textContent=document.getElementById('audioTitle')?.textContent||'التسجيل الصوتي';document.getElementById('audioMiniSubtitle').textContent=document.getElementById('audioSubtitle')?.textContent||'MEDIX';document.getElementById('audioMiniPlayBtn').innerHTML=audioEl.paused?'<i class="fa-solid fa-play"></i>':'<i class="fa-solid fa-pause"></i>';const pct=audioEl.duration?Math.max(0,Math.min(100,audioEl.currentTime/audioEl.duration*100)):0;const fill=document.getElementById('audioMiniProgressFill');if(fill)fill.style.width=pct+'%';const time=document.getElementById('audioMiniTime');if(time)time.textContent=formatAudioTime(audioEl.currentTime||0)+' / '+formatAudioTime(audioEl.duration||0);}
        function mxAudioNotesKey(url){return 'medix_audio_notes:'+getUserKey()+':'+mxAudioKeyPart(url);}
        function mxGetAudioNotes(url){try{return JSON.parse(localStorage.getItem(mxAudioNotesKey(url))||'[]')}catch(e){return []}}
        function mxSaveAudioNotes(url,items){try{localStorage.setItem(mxAudioNotesKey(url),JSON.stringify(items))}catch(e){alert('مساحة التخزين المحلية ممتلئة؛ تعذر حفظ الملاحظة.');}}
        function mxRenderAudioNotes(url){const list=document.getElementById('audioNotesList');if(!list)return;const items=mxGetAudioNotes(url).map((n,index)=>({n,index})).sort((a,b)=>(Number(a.n.time)||0)-(Number(b.n.time)||0));list.innerHTML=items.length?items.map(({n,index})=>'<div class="audio-note-item '+(n.kind==='marker'?'is-marker':'')+'"><button type="button" onclick="audioJumpToNote('+Number(n.time||0)+')" title="الانتقال للنقطة">'+formatAudioTime(Number(n.time)||0)+'</button><span>'+escapeHtml(n.text||'نقطة محفوظة')+'</span><button type="button" onclick="audioDeleteNote('+index+')" aria-label="حذف الملاحظة"><i class="fa-solid fa-trash"></i></button></div>').join(''):'<div style="font-size:.78rem;color:var(--beige-light);opacity:.7;text-align:center;padding:5px">لا توجد علامات أو ملاحظات بعد.</div>';mxRenderAudioTimelineMarkers();}
        function audioAddMarker(){if(!audioEl||!medixCurrentAudioDownload?.url)return;const url=medixCurrentAudioDownload.url,items=mxGetAudioNotes(url);items.push({time:Math.floor(audioEl.currentTime||0),text:'نقطة مهمة',kind:'marker',createdAt:Date.now()});mxSaveAudioNotes(url,items);mxRenderAudioNotes(url);}
        function audioSaveNote(){if(!audioEl||!medixCurrentAudioDownload?.url)return;const input=document.getElementById('audioNoteInput'),value=String(input?.value||'').trim();if(!value){input?.focus();return;}const url=medixCurrentAudioDownload.url,items=mxGetAudioNotes(url);items.push({time:Math.floor(audioEl.currentTime||0),text:value,kind:'note',createdAt:Date.now()});mxSaveAudioNotes(url,items);input.value='';mxRenderAudioNotes(url);}
        function audioDeleteNote(index){const url=medixCurrentAudioDownload?.url;if(!url)return;const items=mxGetAudioNotes(url);items.splice(index,1);mxSaveAudioNotes(url,items);mxRenderAudioNotes(url);}
        function audioJumpToNote(time){if(!audioEl)return;audioEl.currentTime=Math.max(0,Math.min(Number(audioEl.duration)||Number(time),Number(time)||0));restoreAudioPlayer();if(audioEl.paused)audioTogglePlay();}
        let mxAudioLoopState=null;
        function mxRenderAudioLoop(){const readout=document.getElementById('audioLoopReadout');if(readout)readout.textContent=mxAudioLoopState?'A '+formatAudioTime(mxAudioLoopState.a)+'  —  B '+formatAudioTime(mxAudioLoopState.b):'التكرار غير مفعل';['audioSetA','audioSetB'].forEach(id=>{const el=document.getElementById(id);if(el)el.classList.toggle('active',!!mxAudioLoopState&&(id==='audioSetA'?Number.isFinite(mxAudioLoopState.a):Number.isFinite(mxAudioLoopState.b)));});}
        function audioSetLoopPoint(point){if(!audioEl||!Number.isFinite(audioEl.currentTime))return;const t=audioEl.currentTime;if(point==='A'){mxAudioLoopState={a:t,b:mxAudioLoopState?.b};}else{if(!mxAudioLoopState||!Number.isFinite(mxAudioLoopState.a)){mxAudioLoopState={a:Math.max(0,t-5),b:t};}else if(t<=mxAudioLoopState.a){mxAudioLoopState={a:t,b:mxAudioLoopState.a};}else mxAudioLoopState={a:mxAudioLoopState.a,b:t};}if(Number.isFinite(mxAudioLoopState.a)&&Number.isFinite(mxAudioLoopState.b)&&mxAudioLoopState.b-mxAudioLoopState.a<1){mxAudioLoopState=null;window.novaToast?.('حدد نقطتين بينهما ثانية واحدة على الأقل','warning');}mxRenderAudioLoop();mxRenderAudioTimelineMarkers();mxSaveAudioPosition();}
        function audioClearLoop(){mxAudioLoopState=null;mxRenderAudioLoop();mxRenderAudioTimelineMarkers();mxSaveAudioPosition();}
        function mxRenderAudioTimelineMarkers(){const bar=document.getElementById('audioProgressBar'),layer=document.getElementById('audioTimelineMarkers');if(!bar||!layer)return;const duration=Number(audioEl?.duration);if(!Number.isFinite(duration)||duration<=0){layer.innerHTML='';return;}const notes=medixCurrentAudioDownload?.url?mxGetAudioNotes(medixCurrentAudioDownload.url):[];const markers=notes.map(n=>({time:Number(n.time)||0,kind:n.kind||'note',label:n.text||'ملاحظة'}));if(mxAudioLoopState){markers.push({time:mxAudioLoopState.a,kind:'loop-a',label:'A'});markers.push({time:mxAudioLoopState.b,kind:'loop-b',label:'B'});}layer.innerHTML=markers.filter(m=>m.time>=0&&m.time<=duration).map(m=>'<button type="button" class="audio-timeline-marker '+m.kind+'" style="left:'+Math.min(100,m.time/duration*100)+'%" title="'+escapeHtml(m.label)+' · '+formatAudioTime(m.time)+'" aria-label="انتقال إلى '+formatAudioTime(m.time)+'" onclick="event.stopPropagation();audioJumpToNote('+m.time+')"></button>').join('');}
        function audioToggleFocusMode(){const modal=document.getElementById('audioPlayerModal');if(!modal)return;modal.classList.toggle('audio-focus-mode');const active=modal.classList.contains('audio-focus-mode');const btn=document.getElementById('audioFocusToggle');if(btn){btn.classList.toggle('active',active);btn.innerHTML=active?'<i class="fa-solid fa-expand"></i> إنهاء التركيز':'<i class="fa-solid fa-bullseye"></i> تركيز';}}
        function mxAudioSilenceKey(){return 'medix_audio_skip_silence:'+getUserKey();}
        let mxAudioSilenceEnabled=false,mxSilenceSince=0,mxLastSilenceJump=0;
        function audioToggleSilenceSkip(enabled){mxAudioSilenceEnabled=!!enabled;mxSilenceSince=0;mxLastSilenceJump=0;try{localStorage.setItem(mxAudioSilenceKey(),enabled?'1':'0');}catch(e){}}
        function mxProcessAudioSilence(energy,now){if(!mxAudioSilenceEnabled||!audioEl||audioEl.paused||!Number.isFinite(audioEl.duration))return;if(energy<.012){if(!mxSilenceSince)mxSilenceSince=now;if(now-mxSilenceSince>650&&now-mxLastSilenceJump>300){mxLastSilenceJump=now;audioEl.currentTime=Math.min(audioEl.duration,audioEl.currentTime+.45);}}else{mxSilenceSince=0;mxLastSilenceJump=0;}}
        document.addEventListener('visibilitychange',()=>{if(document.hidden)mxSaveAudioPosition();});
        window.addEventListener('pagehide',mxSaveAudioPosition);
        function audioTogglePlay() {
            if (!audioEl) return;
            if (audioEl.paused) {
                audioEl.play().then(()=>{mxUpdateMediaSessionState();document.getElementById('audioPlayBtn').innerHTML='<i class="fa-solid fa-pause"></i>';mxUpdateAudioMini();}).catch(()=>{});
            } else {
                audioEl.pause();
                document.getElementById('audioPlayBtn').innerHTML = '<i class="fa-solid fa-play"></i>';
                mxUpdateAudioMini();
            }
        }
        function audioSeek(seconds) {
            if (!audioEl || !Number.isFinite(audioEl.duration) || audioEl.duration <= 0) return;
            const next = Math.max(0, Math.min(audioEl.duration, (Number(audioEl.currentTime) || 0) + Number(seconds || 0)));
            try { audioEl.currentTime = next; } catch (_) { return; }
            const current=document.getElementById('audioCurrentTime');
            if(current)current.textContent=formatAudioTime(next);
            const fill=document.getElementById('audioProgressFill');
            if(fill)fill.style.width=(next/audioEl.duration*100)+'%';
            mxUpdateAudioMini();
            mxSaveAudioPosition();
        }
        let mxAudioSpeed = 1;
        let mxSpeedDialPointer = null;
        let mxSpeedDialStartAngle = 0;
        let mxSpeedDialStartValue = 1;
        function mxRenderAudioSpeed(){
            const dial=document.getElementById('audioSpeedDial');if(!dial)return;
            const value=Math.max(.5,Math.min(3,Number(mxAudioSpeed)||1));
            const angle=-135+((value-.5)/2.5)*270;
            dial.style.setProperty('--dial-angle',angle+'deg');
            dial.setAttribute('aria-valuenow',value.toFixed(2));
            document.getElementById('audioSpeedValue').textContent=value.toFixed(2)+'×';
            document.getElementById('audioSpeedDialValue').textContent=value.toFixed(2);
            document.querySelectorAll('.audio-speed-quick').forEach(button=>{
                const quick=Number(button.dataset.quickSpeed);
                const active=Math.abs(quick-value)<0.001;
                button.classList.toggle('active',active);
                button.setAttribute('aria-pressed',active?'true':'false');
            });
        }
        function audioSetSpeed(speed){
            if(!audioEl)return;
            mxAudioSpeed=Math.round(Math.max(.5,Math.min(3,Number(speed)||1))*20)/20;
            audioEl.playbackRate=mxAudioSpeed;
            mxRenderAudioSpeed();
        }
        function mxSpeedDialAngle(event,dial){
            const rect=dial.getBoundingClientRect(),cx=rect.left+rect.width/2,cy=rect.top+rect.height/2;
            return Math.atan2(event.clientY-cy,event.clientX-cx)*180/Math.PI;
        }
        function mxNormalizeDialDelta(delta){while(delta>180)delta-=360;while(delta<-180)delta+=360;return delta;}
        function mxInitAudioSpeedDial(){
            const dial=document.getElementById('audioSpeedDial');if(!dial||dial.dataset.ready)return;dial.dataset.ready='1';
            dial.addEventListener('pointerdown',e=>{
                e.preventDefault();mxSpeedDialPointer=e.pointerId;mxSpeedDialStartAngle=mxSpeedDialAngle(e,dial);mxSpeedDialStartValue=mxAudioSpeed;
                dial.setPointerCapture(e.pointerId);dial.classList.add('dragging');
            });
            dial.addEventListener('pointermove',e=>{
                if(mxSpeedDialPointer!==e.pointerId)return;
                const delta=mxNormalizeDialDelta(mxSpeedDialAngle(e,dial)-mxSpeedDialStartAngle);
                audioSetSpeed(mxSpeedDialStartValue+(delta/270)*2.5);
            });
            const end=e=>{if(mxSpeedDialPointer!==e.pointerId)return;mxSpeedDialPointer=null;dial.classList.remove('dragging');};
            dial.addEventListener('pointerup',end);dial.addEventListener('pointercancel',end);
            dial.addEventListener('wheel',e=>{e.preventDefault();audioSetSpeed(mxAudioSpeed+(e.deltaY<0?.05:-.05));},{passive:false});
            dial.addEventListener('keydown',e=>{
                if(['ArrowUp','ArrowRight'].includes(e.key)){e.preventDefault();audioSetSpeed(mxAudioSpeed+.05);}
                else if(['ArrowDown','ArrowLeft'].includes(e.key)){e.preventDefault();audioSetSpeed(mxAudioSpeed-.05);}
                else if(e.key==='Home'){e.preventDefault();audioSetSpeed(.5);}
                else if(e.key==='End'){e.preventDefault();audioSetSpeed(3);}
            });
            mxRenderAudioSpeed();
        }
        function formatAudioTime(sec) {
            if (!isFinite(sec)) return '0:00';
            const m = Math.floor(sec / 60);
            const s = Math.floor(sec % 60);
            return `${m}:${String(s).padStart(2, '0')}`;
        }
        let mxAudioSeekDrag=null;
        function mxSeekAudioFromPointer(event,bar){
            if(!bar||!audioEl||!Number.isFinite(audioEl.duration)||audioEl.duration<=0)return;
            const rect=bar.getBoundingClientRect();
            if(!rect.width)return;
            // LTR timeline: left edge is the beginning, right edge is the end.
            const pct=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));
            audioEl.currentTime=pct*audioEl.duration;
            const fill=document.getElementById('audioProgressFill');
            if(fill)fill.style.width=(pct*100)+'%';
            const current=document.getElementById('audioCurrentTime');
            if(current)current.textContent=formatAudioTime(audioEl.currentTime);
            if(bar.id==='audioMiniProgressBar')mxUpdateAudioMini();
        }
        (function mxEnableAudioScrubbing(){
            const bars=[document.getElementById('audioProgressBar'),document.getElementById('audioMiniProgressBar')].filter(Boolean);
            bars.forEach(bar=>{
            if(bar.dataset.mxDragReady==='1')return;
            bar.dataset.mxDragReady='1';
            bar.setAttribute('role','slider');
            bar.setAttribute('tabindex','0');
            bar.setAttribute('aria-label','موضع التسجيل الصوتي');
            bar.setAttribute('aria-valuemin','0');
            bar.addEventListener('pointerdown',event=>{
                if(bar.id==='audioMiniProgressBar')event.stopPropagation();
                if(event.button!==undefined&&event.button!==0)return;
                if(!audioEl||!Number.isFinite(audioEl.duration)||audioEl.duration<=0)return;
                event.preventDefault();
                mxAudioSeekDrag={pointerId:event.pointerId,bar};
                bar.classList.add('is-seeking');
                try{bar.setPointerCapture(event.pointerId);}catch(_){}
                mxSeekAudioFromPointer(event,bar);
            });
            bar.addEventListener('pointermove',event=>{
                if(bar.id==='audioProgressBar')mxShowAudioSeekPreview(event,bar);
                if(!mxAudioSeekDrag||mxAudioSeekDrag.pointerId!==event.pointerId)return;
                event.preventDefault();
                mxSeekAudioFromPointer(event,bar);
            });
            bar.addEventListener('pointerleave',()=>{if(!mxAudioSeekDrag)document.getElementById('audioSeekPreview')?.classList.remove('visible');});
            if(bar.id==='audioMiniProgressBar')bar.addEventListener('click',event=>event.stopPropagation());
            const finish=event=>{
                if(!mxAudioSeekDrag||mxAudioSeekDrag.pointerId!==event.pointerId)return;
                mxSeekAudioFromPointer(event,bar);
                mxAudioSeekDrag=null;bar.classList.remove('is-seeking');
                try{if(bar.hasPointerCapture(event.pointerId))bar.releasePointerCapture(event.pointerId);}catch(_){}
            };
            bar.addEventListener('pointerup',finish);
            bar.addEventListener('pointercancel',finish);
            bar.addEventListener('lostpointercapture',()=>{
                mxAudioSeekDrag=null;bar.classList.remove('is-seeking');
            });
            bar.addEventListener('keydown',event=>{
                if(!audioEl||!Number.isFinite(audioEl.duration)||audioEl.duration<=0)return;
                let next=null;
                if(event.key==='ArrowLeft')next=audioEl.currentTime+5;
                else if(event.key==='ArrowRight')next=audioEl.currentTime-5;
                else if(event.key==='Home')next=0;
                else if(event.key==='End')next=audioEl.duration;
                if(next===null)return;
                event.preventDefault();audioEl.currentTime=Math.max(0,Math.min(audioEl.duration,next));
            });
            });
        })();
        function mxShowAudioSeekPreview(event,bar){const tip=document.getElementById('audioSeekPreview');if(!tip||!audioEl||!Number.isFinite(audioEl.duration)||!audioEl.duration)return;const rect=bar.getBoundingClientRect(),pct=Math.max(0,Math.min(1,(event.clientX-rect.left)/rect.width));tip.textContent=formatAudioTime(pct*audioEl.duration);tip.style.left=(pct*100)+'%';tip.style.right='auto';tip.classList.add('visible');}
        document.addEventListener('keydown',function(e){
            if(!audioEl||!audioEl.src||!Number.isFinite(audioEl.duration)||audioEl.duration<=0)return;
            if(document.getElementById('audioPlayerModal')?.style.display!=='flex' &&
               !document.getElementById('audioMiniPlayer')?.classList.contains('active'))return;
            const target=e.target;
            if(target?.isContentEditable||target?.closest?.('#audioSpeedDial')||/^(INPUT|TEXTAREA|SELECT)$/.test(target?.tagName||''))return;
            // Seek shortcuts must work even when a player button has keyboard focus.
            if(e.key==='ArrowLeft'||e.key==='ArrowRight'){
                e.preventDefault();e.stopImmediatePropagation();
                audioSeek(e.key==='ArrowLeft'?5:-5);
                return;
            }
            if(e.code==='Space'&&!/^(BUTTON|A)$/.test(target?.tagName||'')){
                e.preventDefault();e.stopImmediatePropagation();audioTogglePlay();
            }
        });

        let pdfCurrentFile = null;
        let pdfCurrentList = [];
        let pdfCurrentIndex = 0;
        let pdfZoomLevel = 1;
        let pdfCompleted = new Set();
        function loadPdfCompleted() {
            try { const r = readMedixScopedLegacy('nova_completed_resources'); pdfCompleted = new Set(r ? JSON.parse(r) : []); } catch (e) { pdfCompleted = new Set(); }
        }
        function savePdfCompleted() { localStorage.setItem('nova_completed_resources:' + getUserKey(), JSON.stringify([...pdfCompleted])); }
        function getFilesForContext(subject, block, type, subType) {
            let files = [];
            try {
                if (type === 'Lecture Records') files = [...(subjectFiles[subject]?.[block]?.[type] || []), ...(subjectFiles[subject]?.[block]?.Data?.Records || [])];
                else if (type === 'Data') {
                    if (subType) files = subjectFiles[subject]?.[block]?.['Data']?.[subType] || [];
                    else {
                        const d = subjectFiles[subject]?.[block]?.['Data'] || {};
                        Object.values(d).forEach(arr => files.push(...arr));
                    }
                } else {
                    files = subjectFiles[subject]?.[block]?.[type] || [];
                }
            } catch (e) {}
            return files.filter(f => !isAudioUrl(f.url));
        }
        function setMedixPdfSource(url) { window.mxPdfReader.open(url||'',pdfCurrentFile?.name||''); }
        function isMedixImageUrl(url) { return /\.(png|jpe?g|webp)(?:[?#]|$)/i.test(String(url || '')); }
        function openMedixImage(url,name,subject,block,type,subType) {
            if(!mxBlockCanOpen(block)||!mxResourceCanOpen(url))return;
            document.getElementById('medixImageViewer')?.remove();
            const overlay=document.createElement('div');overlay.id='medixImageViewer';overlay.className='medix-image-viewer';
            const panel=document.createElement('div');panel.className='medix-image-panel';
            const bar=document.createElement('div');bar.className='medix-image-bar';
            const title=document.createElement('strong');title.textContent=name;bar.append(title);
            const viewport=document.createElement('div');viewport.className='medix-image-viewport';
            const img=document.createElement('img');img.alt=name;viewport.append(img);
            let zoom=100;const resize=()=>{img.style.width=zoom+'%';img.style.maxWidth='none';};
            const close=()=>{overlay.remove();document.removeEventListener('keydown',onKey);};
            const onKey=e=>{if(e.key==='Escape')close();};
            const button=(label,fn)=>{const b=document.createElement('button');b.type='button';b.textContent=label;b.onclick=fn;bar.append(b);};
            button('−',()=>{zoom=Math.max(50,zoom-25);resize();});button('+',()=>{zoom=Math.min(400,zoom+25);resize();});
            button('100%',()=>{zoom=100;resize();});button('إغلاق',close);
            panel.append(bar,viewport);overlay.append(panel);document.body.append(overlay);
            overlay.addEventListener('click',e=>{if(e.target===overlay)close();});document.addEventListener('keydown',onKey);
            resize();
            Promise.resolve(window.mxFreshFileUrl ? window.mxFreshFileUrl(url) : url).then(src=>{if(overlay.isConnected)img.src=src;}).catch(()=>{if(overlay.isConnected)title.textContent='تعذر تحميل الصورة. أغلقها وحاول مجددًا.';});
            if(typeof setLastOpened==='function')setLastOpened({url,name,subject,block,type,subType,fileType:'image'});
        }
        function openPDFViewer(url, name, subject, block, type, subType, event) {
            if (event) { event.preventDefault(); event.stopPropagation(); }
            if (isMedixImageUrl(url)) return openMedixImage(url,name,subject,block,type,subType);
            const list = getFilesForContext(subject, block, type, subType);
            openPDFViewerWithList(url, name, subject, block, type, subType, list);
        }
        function openPDFViewerWithList(url, name, subject, block, type, subType, list) {
            if(!mxBlockCanOpen(block)||!mxResourceCanOpen(url))return;
            if(isMedixImageUrl(url))return openMedixImage(url,name,subject,block,type,subType);
            pdfCurrentList = list && list.length ? list : [{ name, url }];
            pdfCurrentIndex = pdfCurrentList.findIndex(f => f.url === url);
            if (pdfCurrentIndex < 0) { pdfCurrentList = [{ name, url }]; pdfCurrentIndex = 0; }
            pdfCurrentFile = { url, name, subject, block, type, subType }; window.mxSetTest?.(pdfCurrentFile);
            pdfZoomLevel = 1;
            document.getElementById('pdfViewerModal').style.display = 'flex';
            document.getElementById('pdfTitle').innerText = name;
            setMedixPdfSource(url);
            document.getElementById('pdfZoomLevel').innerText = '100%';

            updatePdfNavButtons();
            updatePdfBookmarkButton();
            updatePdfCompleteButton();
            updatePdfStatusButtons();
            setLastOpened({ url, name, subject, block, type, subType, fileType: 'pdf' });
        }
        function updatePdfNavButtons() {
            const prev = document.getElementById('pdfPrevBtn');
            const next = document.getElementById('pdfNextBtn');
            if (prev) prev.disabled = pdfCurrentIndex <= 0;
            if (next) next.disabled = pdfCurrentIndex >= pdfCurrentList.length - 1;
        }
        function pdfNav(dir) {
            const newIdx = pdfCurrentIndex + dir;
            if (newIdx < 0 || newIdx >= pdfCurrentList.length) return;
            pdfCurrentIndex = newIdx;
            const file = pdfCurrentList[newIdx];
            pdfCurrentFile.url = file.url;
            pdfCurrentFile.name = file.name;
            pdfZoomLevel=1;document.getElementById("pdfZoomLevel").innerText="100%";
            setMedixPdfSource(file.url);
            document.getElementById('pdfTitle').innerText = file.name;
            updatePdfNavButtons();
            updatePdfBookmarkButton();
            updatePdfCompleteButton();
            updatePdfStatusButtons();
            setLastOpened({ ...pdfCurrentFile, fileType: 'pdf' });
        }
        function pdfZoom(delta) {
            pdfZoomLevel = Math.max(0.5, Math.min(2, pdfZoomLevel + delta));
            window.mxPdfReader.setZoom(pdfZoomLevel);
            document.getElementById('pdfZoomLevel').innerText = Math.round(pdfZoomLevel * 100) + '%';
        }
        function updatePdfBookmarkButton() {
            const btn = document.getElementById('pdfBookmarkBtn');
            if (!btn || !pdfCurrentFile) return;
            const saved = isSaved(pdfCurrentFile.url);
            btn.classList.toggle('active', saved);
            btn.innerHTML = saved ? '<i class="fa-solid fa-star"></i>' : '<i class="fa-regular fa-star"></i>';
        }
        function pdfToggleBookmark() {
            if (!pdfCurrentFile) return;
            toggleSave(pdfCurrentFile.url, pdfCurrentFile.name, pdfCurrentFile.subject, pdfCurrentFile.block, pdfCurrentFile.type, pdfCurrentFile.subType);
            updatePdfBookmarkButton();
        }
        function updatePdfCompleteButton() {
            const btn = document.getElementById('pdfCompleteBtn');
            if (!btn || !pdfCurrentFile) return;
            const done = pdfCompleted.has(pdfCurrentFile.url);
            btn.classList.toggle('active', done);
            btn.innerHTML = done ? '<i class="fa-solid fa-circle-check"></i>' : '<i class="fa-regular fa-circle-check"></i>';
        }
        function pdfToggleComplete() {
            if (!pdfCurrentFile) return;
            const url = pdfCurrentFile.url;
            if (pdfCompleted.has(url)) pdfCompleted.delete(url); else pdfCompleted.add(url);
            savePdfCompleted();
            updatePdfCompleteButton();
        }
        function closePDFViewer() {
            setMedixPdfSource('');
            document.getElementById('pdfViewerModal').style.display = 'none';
            mxRefreshResume();
        }

        function initCarousel() {
            const slides = document.querySelectorAll('.carousel-slide');
            const indicators = document.getElementById('carouselIndicators');
            const container = document.getElementById('mainCarousel');
            if (!slides.length || !indicators || !container) return;

            let currentIndex = 0;

            indicators.innerHTML = '';
            slides.forEach((_, i) => {
                const dot = document.createElement('button');
                dot.type = 'button';
                dot.className = 'dot' + (i === 0 ? ' active' : '');
                dot.setAttribute('aria-label', `Slide ${i + 1}`);
                dot.addEventListener('click', (e) => {
                    e.stopPropagation();
                    goToSlide(i);
                });
                indicators.appendChild(dot);
            });

            function applyState(index) {
                slides.forEach((s, i) => s.classList.toggle('active', i === index));
                indicators.querySelectorAll('.dot').forEach((d, i) => d.classList.toggle('active', i === index));
                currentIndex = index;
            }

            function goToSlide(index) {
                if (index === currentIndex) return;
                applyState(index);
            }
            function nextSlide() { goToSlide((currentIndex + 1) % slides.length); }
            function prevSlide() { goToSlide((currentIndex - 1 + slides.length) % slides.length); }

            container.querySelector('.medix-slide-prev')?.addEventListener('click', prevSlide);
            container.querySelector('.medix-slide-next')?.addEventListener('click', nextSlide);

            let touchStartX = 0, touchStartY = 0, isSwiping = false;
            container.addEventListener('touchstart', (e) => {
                const t = e.changedTouches[0];
                touchStartX = t.screenX;
                touchStartY = t.screenY;
                isSwiping = true;
            }, { passive: true });

            container.addEventListener('touchend', (e) => {
                if (!isSwiping) return;
                isSwiping = false;
                const t = e.changedTouches[0];
                const dx = t.screenX - touchStartX;
                const dy = t.screenY - touchStartY;
                if (Math.abs(dx) < 45 || Math.abs(dx) < Math.abs(dy)) return;
                if (dx > 0) nextSlide(); else prevSlide();
            }, { passive: true });

            document.addEventListener('keydown', (e) => {
                const tag = (document.activeElement && document.activeElement.tagName) || '';
                if (/INPUT|TEXTAREA|SELECT/.test(tag)) return;
                if (!document.getElementById('homeSection')?.classList.contains('active')) return;
                if (e.key === 'ArrowRight') prevSlide();
                else if (e.key === 'ArrowLeft') nextSlide();
            });

            applyState(0);
        }


        let _alarmCtx = null;
        function getAlarmCtx() {
            if (!_alarmCtx) {
                try { _alarmCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return null; }
            }
            if (_alarmCtx.state === 'suspended') {
                try { _alarmCtx.resume(); } catch (e) {}
            }
            return _alarmCtx;
        }
        function ensureAudioCtx() { getAlarmCtx(); }

        // Pulse is reserved for "فكرني". Other timer sounds remain unchanged.
        let appointmentPulseSource = null;
        let appointmentPulseGain = null;
        let appointmentPulseOwner = null;
        let appointmentPulseItems = [];
        let appointmentPulseBuffer = null;
        let appointmentPulsePreviousFocus = null;
        let appointmentPreviewSource = null;
        let appointmentPreviewGain = null;

        function appointmentPulseKey() { return 'medix_ringing_appointments:' + getUserKey(); }
        function readAppointmentPulse() {
            try {
                const items = JSON.parse(localStorage.getItem(appointmentPulseKey()) || '[]');
                return Array.isArray(items) ? items : [];
            } catch (e) { return []; }
        }
        function saveAppointmentPulse(items) {
            try { localStorage.setItem(appointmentPulseKey(), JSON.stringify(items)); } catch (e) {}
        }
        function alarmPreferencesKey() { return 'medix_alarm_preferences:' + getUserKey(); }
        function getAlarmPreferences() {
            try {
                const p = JSON.parse(localStorage.getItem(alarmPreferencesKey()) || '{}');
                return { sound: ['pulse','chime','beep','marimba'].includes(p.sound) ? p.sound : 'pulse',
                    volume: Number.isFinite(p.volume) ? Math.max(0,Math.min(100,p.volume)) : 65 };
            } catch (e) { return { sound:'pulse', volume:65 }; }
        }
        function loadAlarmPreferences() {
            const p = getAlarmPreferences();
            document.getElementById('apptSound').value = p.sound;
            document.getElementById('apptVolume').value = String(p.volume);
        }
        function saveAlarmPreferences() {
            const previous = getAlarmPreferences();
            const p = { sound: document.getElementById('apptSound').value, volume: Number(document.getElementById('apptVolume').value) };
            try { localStorage.setItem(alarmPreferencesKey(), JSON.stringify(p)); } catch (e) {}
            if (previous.sound !== p.sound) {
                stopAppointmentPreview();
                appointmentPulseBuffer = null;
                if (appointmentPulseSource) { stopAppointmentPulseAudio(); startAppointmentPulseAudio(); }
            }
            if (appointmentPulseGain) appointmentPulseGain.gain.value = p.volume / 100;
            if (appointmentPreviewGain) appointmentPreviewGain.gain.value = p.volume / 100;
        }
        function makeAppointmentPulseBuffer(ctx, sound = 'pulse') {
            const rate = ctx.sampleRate;
            const buffer = ctx.createBuffer(1, rate * 3, rate);
            const data = buffer.getChannelData(0);
            const tau = 2 * Math.PI;
            if (sound !== 'pulse') {
                const notes = sound === 'chime' ? [[0,659,.85],[.32,784,1],[1.45,659,.85],[1.77,784,1]]
                    : sound === 'marimba' ? [523,659,784,1046,784,659].map((f,i) => [.07+i*.43,f,.52])
                    : Array.from({length:6},(_,i) => [.1+i*.43,880,.19]);
                notes.forEach(([at,f,duration]) => {
                    const start = Math.floor(at*rate);
                    for (let i=0; i<duration*rate && start+i<data.length; i++) {
                        const t=i/rate, phase=tau*f*t;
                        const fade=Math.max(0,Math.min(1,t/.008,(duration-t)/.035));
                        const wave = sound === 'beep' ? .8*Math.sin(phase)+.12*Math.sin(3*phase)
                            : sound === 'marimba' ? (.75*Math.sin(phase)+.3*Math.sin(3.01*phase)*Math.exp(-8*t))*Math.exp(-7*t)
                            : (.65*Math.sin(phase)+.25*Math.sin(2.01*phase)*Math.exp(-3*t))*Math.exp(-4*t);
                        data[start+i] += .65*fade*wave;
                    }
                });
                return buffer;
            }
            for (let n = 0; n < 10; n++) {
                const start = Math.floor((0.07 + n * 0.285) * rate);
                const count = Math.floor(0.14 * rate);
                const volume = n % 2 ? 0.55 : 0.9;
                for (let i = 0; i < count && start + i < data.length; i++) {
                    const t = i / rate;
                    const fade = Math.max(0, Math.min(1, t / 0.008, (0.14 - t) / 0.035));
                    const phase = tau * 440 * t;
                    data[start + i] = fade * volume * (0.8 * Math.sin(phase) + 0.12 * Math.sin(3 * phase));
                }
            }
            return buffer;
        }
        function stopAppointmentPulseAudio() {
            if (appointmentPulseSource) {
                try { appointmentPulseSource.stop(); } catch (e) {}
                appointmentPulseSource.disconnect();
                appointmentPulseSource = null;
            }
            if (appointmentPulseGain) { appointmentPulseGain.disconnect(); appointmentPulseGain = null; }
        }
        function stopAppointmentPreview() {
            if (appointmentPreviewSource) {
                appointmentPreviewSource.onended = null;
                try { appointmentPreviewSource.stop(); } catch (e) {}
                appointmentPreviewSource.disconnect(); appointmentPreviewSource = null;
            }
            if (appointmentPreviewGain) { appointmentPreviewGain.disconnect(); appointmentPreviewGain = null; }
            const button = document.getElementById('apptPreview');
            if (button) button.textContent = 'سماع الصوت';
        }
        function previewAppointmentSound() {
            if (appointmentPreviewSource) { stopAppointmentPreview(); return; }
            if (appointmentPulseSource) return;
            const ctx = getAlarmCtx();
            if (!ctx) { document.getElementById('apptFormStatus').textContent = 'الصوت غير متاح في هذا المتصفح.'; return; }
            const p = getAlarmPreferences(), source = ctx.createBufferSource(), gain = ctx.createGain();
            source.buffer = makeAppointmentPulseBuffer(ctx,p.sound);
            gain.gain.value = p.volume / 100;
            source.connect(gain); gain.connect(ctx.destination);
            appointmentPreviewSource = source; appointmentPreviewGain = gain;
            source.onended = stopAppointmentPreview;
            document.getElementById('apptPreview').textContent = '■ إيقاف المعاينة';
            source.start();
        }
        function startAppointmentPulseAudio() {
            const ctx = getAlarmCtx();
            const unlock = document.getElementById('appointmentPulseUnlock');
            if (!ctx) { if (unlock) unlock.hidden = false; return; }
            if (!appointmentPulseSource) {
                stopAppointmentPreview();
                const p = getAlarmPreferences();
                if (!appointmentPulseBuffer) appointmentPulseBuffer = makeAppointmentPulseBuffer(ctx,p.sound);
                const source = ctx.createBufferSource();
                source.buffer = appointmentPulseBuffer;
                source.loop = true;
                appointmentPulseGain = ctx.createGain();
                appointmentPulseGain.gain.value = p.volume / 100;
                source.connect(appointmentPulseGain);
                appointmentPulseGain.connect(ctx.destination);
                source.start();
                appointmentPulseSource = source;
            }
            if (unlock) unlock.hidden = ctx.state === 'running';
            if (ctx.state !== 'running') {
                ctx.resume().then(() => {
                    if (unlock) unlock.hidden = ctx.state === 'running';
                }).catch(() => { if (unlock) unlock.hidden = false; });
            }
        }
        function renderAppointmentPulse() {
            const overlay = document.getElementById('appointmentPulseOverlay');
            const list = document.getElementById('appointmentPulseList');
            if (!overlay || !list) return;
            if (!appointmentPulseItems.length) {
                const wasOpen = !overlay.hidden;
                if (overlay.open) overlay.close();
                overlay.hidden = true;
                if (wasOpen && appointmentPulsePreviousFocus?.isConnected) appointmentPulsePreviousFocus.focus();
                appointmentPulsePreviousFocus = null;
                return;
            }
            const wasHidden = overlay.hidden;
            if (wasHidden) appointmentPulsePreviousFocus = document.activeElement;
            list.replaceChildren();
            appointmentPulseItems.forEach(item => {
                const row = document.createElement('div');
                row.className = 'appointment-pulse-item';
                const title = document.createElement('span');
                title.textContent = item.title || 'موعد';
                const stop = document.createElement('button');
                stop.type = 'button';
                stop.textContent = 'إيقاف التنبيه';
                stop.addEventListener('click', () => dismissAppointmentPulse(item.id));
                const actions = document.createElement('div');
                actions.className = 'pulse-actions';
                const delay = document.createElement('select');
                delay.setAttribute('aria-label', 'مدة الغفوة بالدقائق');
                [5,10,30].forEach(n => delay.add(new Option(n + ' دقائق', String(n))));
                const snooze = document.createElement('button');
                snooze.type = 'button';
                snooze.textContent = 'غفوة';
                snooze.addEventListener('click', () => snoozeAppointmentPulse(item.id, Number(delay.value)));
                actions.append(delay, snooze, stop);
                row.append(title, actions);
                list.appendChild(row);
            });
            overlay.hidden = false;
            if (!overlay.open && typeof overlay.showModal === 'function') overlay.showModal();
            if (wasHidden) list.querySelector('button')?.focus();
        }
        function syncAppointmentPulse() {
            const owner = getUserKey();
            if (appointmentPulseOwner !== owner) {
                stopAppointmentPulseAudio();
                appointmentPulseBuffer = null;
                appointmentPulseOwner = owner;
            }
            appointmentPulseItems = readAppointmentPulse();
            renderAppointmentPulse();
            if (appointmentPulseItems.length) startAppointmentPulseAudio();
            else stopAppointmentPulseAudio();
        }
        function ringAppointmentPulse(items) {
            const pending = readAppointmentPulse();
            items.forEach(item => {
                if (!pending.some(p => p.id === item.id)) pending.push({ id: item.id, title: item.title, dateTime: item.dateTime });
            });
            saveAppointmentPulse(pending);
            syncAppointmentPulse();
        }
        function dismissAppointmentPulse(id) {
            const current = readAppointmentPulse();
            const item = current.find(p => p.id === id);
            if (item) recordAlarmHistory(item, 'stopped');
            const pending = current.filter(item => item.id !== id);
            saveAppointmentPulse(pending);
            syncAppointmentPulse();
            if (pending.length) document.querySelector('#appointmentPulseList button')?.focus();
        }
        function snoozeAppointmentPulse(id, minutes) {
            if (![5,10,30].includes(minutes)) return;
            const item = readAppointmentPulse().find(p => p.id === id);
            if (!item) return;
            const list = getAppointments();
            list.push({ id: appointmentId(), title: item.title, dateTime: Date.now() + minutes * 60000, repeat:'none' });
            list.sort((a,b) => a.dateTime-b.dateTime);
            saveAppointments(list);
            recordAlarmHistory(item, 'snoozed');
            saveAppointmentPulse(readAppointmentPulse().filter(p => p.id !== id));
            syncAppointmentPulse();
            renderAppointments();
            startAppointmentsCountdown();
            updateDashExamCard();
        }
        function pauseAppointmentPulseForLogout() {
            stopAppointmentPulseAudio();
            stopAppointmentPreview();
            appointmentPulseBuffer = null;
            appointmentPulseOwner = null;
            appointmentPulseItems = [];
            renderAppointmentPulse();
        }
        window.addEventListener('storage', event => {
            if (appointmentPulseOwner && event.key === appointmentPulseKey()) syncAppointmentPulse();
            if (appointmentPulseOwner && event.key === alarmPreferencesKey()) {
                appointmentPulseBuffer = null;
                loadAlarmPreferences();
                if (appointmentPulseSource) { stopAppointmentPulseAudio(); startAppointmentPulseAudio(); }
            }
        });
        document.addEventListener('visibilitychange', () => {
            if (!document.hidden && appointmentPulseOwner === getUserKey() && appointmentPulseItems.length) {
                startAppointmentPulseAudio();
            }
        });

        function playAlarmSound(type) {
            const ctx = getAlarmCtx();
            if (!ctx) return;
            if (ctx.state === 'suspended') { try { ctx.resume(); } catch (e) {} }
            const start = ctx.currentTime + 0.02;
            const baseFreq = type === 'appointment' ? 1300 : 900;
            const pattern = [
                0, 0.18, 0.36,
                0.66, 0.84, 1.02,
                1.32, 1.50, 1.68,
                1.98, 2.16, 2.34
            ];
            pattern.forEach((offset, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.type = 'square';
                osc.frequency.value = i % 2 === 0 ? baseFreq : baseFreq * 1.33;
                const t = start + offset;
                gain.gain.setValueAtTime(0.0001, t);
                gain.gain.exponentialRampToValueAtTime(0.8, t + 0.012);
                gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
                osc.start(t);
                osc.stop(t + 0.17);
            });
        }

        async function playTimerBeep(isLong) {
            const ctx = getAlarmCtx();
            if (!ctx) return false;
            // Safari/iOS may suspend Web Audio between the start gesture and
            // the timer finishing. Resume first, then schedule against live time.
            try {
                if (ctx.state !== 'running') await ctx.resume();
            } catch (e) {
                console.warn('[GOLDEN FOCUS] Audio context could not resume:', e);
                return false;
            }
            if (ctx.state !== 'running') return false;

            const start = ctx.currentTime + 0.08;
            const freq = isLong ? 784 : 1046.5;
            const beeps = isLong
                ? [0, 0.30, 0.60, 0.90, 1.20, 1.50, 1.80]
                : [0, 0.28, 0.56, 0.84, 1.12, 1.40];
            beeps.forEach((offset, i) => {
                const osc = ctx.createOscillator();
                const gain = ctx.createGain();
                osc.connect(gain);
                gain.connect(ctx.destination);
                osc.type = 'sine';
                osc.frequency.setValueAtTime(i % 2 === 0 ? freq : freq * 1.25, start + offset);
                const t = start + offset;
                gain.gain.setValueAtTime(0.0001, t);
                gain.gain.exponentialRampToValueAtTime(0.24, t + 0.035);
                gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.23);
                osc.start(t);
                osc.stop(t + 0.25);
            });
            return true;
        }

        const TIMER_DURATIONS = { focus: 50 * 60, short: 10 * 60, long: 30 * 60 };
        const FOCUS_DEFAULTS = {focus:50, short:10, long:30, cycles:4, auto:true};
        const TIMER_LABELS = {
            focus: 'GOLDEN FOCUS · وقت التركيز',
            short: 'Short Break · راحة قصيرة',
            long:  'Long Break · راحة طويلة'
        };
        let LONG_BREAK_EVERY = 4;
        const TIMER_CIRC = 552.92;
        let timerMode = 'focus';
        let timerRemaining = TIMER_DURATIONS.focus;
        let timerTotal = TIMER_DURATIONS.focus;
        let timerInterval = null;
        let timerRunning = false;
        let timerDeadline = 0, timerNextTimeout = null, timerAutoStart = true;

        function focusSettingsKey() { return 'medix_focus_settings:' + getUserKey(); }
        function validFocusSettings(value) {
            const v = value || {};
            const bounded = (n, fallback, max) => Number.isInteger(n) && n >= 1 && n <= max ? n : fallback;
            return {focus:bounded(v.focus,50,180), short:bounded(v.short,10,60), long:bounded(v.long,30,120),
                cycles:bounded(v.cycles,4,12), auto:typeof v.auto === 'boolean' ? v.auto : true};
        }
        function updateFocusLabels() {
            const f = TIMER_DURATIONS.focus / 60, s = TIMER_DURATIONS.short / 60, l = TIMER_DURATIONS.long / 60;
            const info = document.getElementById('focusCycleInfo');
            if (info) {
                info.innerHTML =
                    '<i class="fa-solid fa-wand-magic-sparkles" aria-hidden="true"></i>' +
                    '<span>ابدأ بمهمة واحدة، أبعد المشتتات، وخذ استراحة بوعي… ثم عُد أقوى.</span>';
            }
            const labels = {
                focus:{name:'تركيز',duration:f},
                short:{name:'راحة',duration:s},
                long:{name:'راحة طويلة',duration:l}
            };
            document.querySelectorAll('.timer-mode-btn').forEach(b => {
                const item = labels[b.dataset.mode];
                if (!item) return;
                b.innerHTML = '<span class="mode-name">' + item.name + '</span><span class="mode-duration" dir="ltr">' + item.duration + ' min</span>';
                b.setAttribute('dir','rtl');
                b.setAttribute('lang','ar');
                b.setAttribute('aria-label',item.name + ' ' + item.duration + ' minutes');
            });
        }
        function fillFocusSettings(settings) {
            const ids = {focus:'focusMinutes',short:'shortMinutes',long:'longMinutes',cycles:'focusCycles'};
            Object.entries(ids).forEach(([k,id]) => { document.getElementById(id).value = settings[k]; });
            document.getElementById('focusAutoStart').checked = settings.auto;
        }
        function useFocusSettings(settings) {
            TIMER_DURATIONS.focus = settings.focus * 60;
            TIMER_DURATIONS.short = settings.short * 60;
            TIMER_DURATIONS.long = settings.long * 60;
            LONG_BREAK_EVERY = settings.cycles;
            timerAutoStart = settings.auto;
            updateFocusLabels();
        }
        function loadFocusSettings() {
            stopTimer();
            let saved = {};
            try { saved = JSON.parse(localStorage.getItem(focusSettingsKey()) || '{}'); } catch (e) {}
            const settings = validFocusSettings(saved);
            useFocusSettings(settings);
            timerMode = 'focus'; timerTotal = TIMER_DURATIONS.focus; timerRemaining = timerTotal;
            fillFocusSettings(settings);
            document.getElementById('focusSettingsStatus').textContent = '';
            document.querySelectorAll('.timer-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === 'focus'));
            renderTimer();
        }
        function stopFocusForAccount() {
            stopTimer();
            useFocusSettings(FOCUS_DEFAULTS);
            timerMode = 'focus'; timerTotal = TIMER_DURATIONS.focus; timerRemaining = timerTotal;
            document.querySelectorAll('.timer-mode-btn').forEach(b => b.classList.toggle('active', b.dataset.mode === 'focus'));
            renderTimer();
        }
        function saveFocusSettings(defaults = false) {
            const settings = defaults ? {...FOCUS_DEFAULTS} : {
                focus:Number(document.getElementById('focusMinutes').value),
                short:Number(document.getElementById('shortMinutes').value),
                long:Number(document.getElementById('longMinutes').value),
                cycles:Number(document.getElementById('focusCycles').value),
                auto:document.getElementById('focusAutoStart').checked
            };
            const valid = validFocusSettings(settings);
            if (Object.keys(valid).some(k => valid[k] !== settings[k])) {
                document.getElementById('focusSettingsStatus').textContent = 'راجع حدود القيم المطلوبة.';
                return;
            }
            const sessionInProgress = timerRunning || timerRemaining !== timerTotal;
            useFocusSettings(settings);
            try { localStorage.setItem(focusSettingsKey(), JSON.stringify(settings)); } catch (e) {}
            fillFocusSettings(settings);
            if (!timerAutoStart && timerNextTimeout) { clearTimeout(timerNextTimeout); timerNextTimeout = null; }
            if (!sessionInProgress) { timerTotal = TIMER_DURATIONS[timerMode]; timerRemaining = timerTotal; }
            document.getElementById('focusSettingsStatus').textContent = sessionInProgress
                ? 'تم الحفظ. المدد الجديدة تبدأ من الجلسة التالية.' : 'تم حفظ الإعدادات.';
            renderTimer();
        }
        function resetFocusSettings() { saveFocusSettings(true); }
        function rpZEAWYtiB6bJ16NuLbGCc6CZ6jJdKfb63() {
            let raw = {};
            try { raw = JSON.parse(localStorage.getItem(focusSettingsKey()) || '{}'); } catch (e) {}
            const settings = validFocusSettings(raw);
            const inProgress = timerRunning || timerRemaining !== timerTotal;
            useFocusSettings(settings); fillFocusSettings(settings);
            if (!inProgress) { timerTotal = TIMER_DURATIONS[timerMode]; timerRemaining = timerTotal; }
            if (!timerAutoStart && timerNextTimeout) { clearTimeout(timerNextTimeout); timerNextTimeout = null; }
            renderTimer();
        }
        function adjustFocusTimer(minutes) {
            const delta = Math.max(1 - timerRemaining, Math.min(10800 - timerTotal, minutes * 60));
            timerRemaining += delta; timerTotal += delta;
            if (timerRunning) timerDeadline = Date.now() + timerRemaining * 1000;
            renderTimer();
        }

        function loadTimerStats() {
            try { const all = JSON.parse(localStorage.getItem('nova_pomodoro_stats') || '{}'); return all[getUserKey()] || { sessions: 0, minutes: 0 }; } catch (e) { return { sessions: 0, minutes: 0 }; }
        }
        function saveTimerStats(s) {
            let all = {};
            try { all = JSON.parse(localStorage.getItem('nova_pomodoro_stats') || '{}'); } catch (e) {}
            all[getUserKey()] = s;
            localStorage.setItem('nova_pomodoro_stats', JSON.stringify(all));
        }
        function timerRingClass() {
            if (timerMode === 'focus') return '';
            if (timerMode === 'short') return 'break-ring';
            return 'long-ring';
        }
        function timerTextClass() {
            if (timerMode === 'focus') return '';
            if (timerMode === 'short') return 'break-txt';
            return 'long-txt';
        }
        function renderTimer() {
            const timerSection = document.querySelector('.study-timer-section');
            if (timerSection) timerSection.setAttribute('data-focus-mode', timerMode);
            const m = Math.floor(timerRemaining / 60);
            const s = timerRemaining % 60;
            const el = document.getElementById('timerTime');
            if (el) { el.innerText = String(m).padStart(2, '0') + ':' + String(s).padStart(2, '0'); el.className = timerTextClass(); }
            const lbl = document.getElementById('timerLabel');
            if (lbl) lbl.innerText = TIMER_LABELS[timerMode];
            const fill = document.getElementById('timerRingFill');
            if (fill) {
                const elapsed = timerTotal - timerRemaining;
                const offset = TIMER_CIRC * (elapsed / timerTotal);
                fill.style.strokeDashoffset = offset;
                fill.setAttribute('class', 'timer-ring-fill ' + timerRingClass());
            }
            const stats = loadTimerStats();
            const se = document.getElementById('timerSessions'); if (se) se.innerText = stats.sessions;
            const tm = document.getElementById('timerTotalMin'); if (tm) tm.innerText = stats.minutes;
            const cyc = document.getElementById('timerCycle');
            if (cyc) {
                let pos = stats.sessions % LONG_BREAK_EVERY;
                if (timerMode === 'focus') pos += 1;
                if (pos === 0) pos = LONG_BREAK_EVERY;
                cyc.innerText = pos + '/' + LONG_BREAK_EVERY;
            }
        }
        function setTimerMode(mode, btn) {
            if (timerRunning && !confirm('المؤقت شغّال، هل تريد إيقافه وتغيير الوضع؟')) return;
            stopTimer();
            timerMode = mode;
            timerTotal = TIMER_DURATIONS[mode];
            timerRemaining = timerTotal;
            document.querySelectorAll('.timer-mode-btn').forEach(b => b.classList.toggle('active', b === btn));
            renderTimer();
        }
        function toggleTimer() { if (timerRunning) stopTimer(); else startTimer(); }
        function startTimer() {
            if (timerRunning) return;
            if (timerNextTimeout) { clearTimeout(timerNextTimeout); timerNextTimeout = null; }
            if (timerRemaining <= 0) timerRemaining = timerTotal;
            ensureAudioCtx();
            timerRunning = true;
            timerDeadline = Date.now() + timerRemaining * 1000;
            const btn = document.getElementById('timerStartBtn');
            if (btn) btn.innerHTML = '<i class="fa-solid fa-pause"></i> <span>إيقاف مؤقت</span>';
            timerInterval = setInterval(() => {
                const remaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
                if (remaining === timerRemaining) return;
                timerRemaining = remaining;
                if (timerRemaining <= 0) { timerRemaining = 0; renderTimer(); completeTimer(); return; }
                renderTimer();
            }, 250);
            renderTimer();
        }
        function stopTimer() {
            if (timerRunning && timerDeadline) timerRemaining = Math.max(0, Math.ceil((timerDeadline - Date.now()) / 1000));
            timerRunning = false;
            timerDeadline = 0;
            clearInterval(timerInterval);
            if (timerNextTimeout) { clearTimeout(timerNextTimeout); timerNextTimeout = null; }
            const btn = document.getElementById('timerStartBtn');
            if (btn) btn.innerHTML = '<i class="fa-solid fa-play"></i> <span>بدء</span>';
        }
        function resetTimer() { stopTimer(); timerRemaining = timerTotal; renderTimer(); }
        function skipTimer() { completeTimer(true); }
        function completeTimer(skipped = false) {
            stopTimer();
            const wasFocus = (timerMode === 'focus');
            const wasLong = (timerMode === 'long');
            playTimerBeep(wasLong);
            let nextMode = 'focus';
            if (wasFocus && !skipped) {
                const stats = loadTimerStats();
                stats.sessions++;
                stats.minutes += Math.round(timerTotal / 60);
                saveTimerStats(stats);
                if (typeof medixLogActivity === 'function') medixLogActivity('focus', {minutes:Math.round(timerTotal / 60)});
                renderHomeOverview();
                if (stats.sessions % LONG_BREAK_EVERY === 0) nextMode = 'long';
                else nextMode = 'short';
            } else if (wasFocus) { nextMode = 'short'; }
            else { nextMode = 'focus'; }
            timerMode = nextMode;
            timerTotal = TIMER_DURATIONS[nextMode];
            timerRemaining = timerTotal;
            document.querySelectorAll('.timer-mode-btn').forEach(b => { b.classList.toggle('active', b.dataset.mode === nextMode); });
            renderTimer();
            if (timerAutoStart) timerNextTimeout = setTimeout(() => { timerNextTimeout = null; startTimer(); }, 1000);
        }

        function switchExtraTab(tabId, btn) {
            document.querySelectorAll('.extra-tab-content').forEach(el => el.classList.remove('active'));
            document.querySelectorAll('.extra-tab-btn').forEach(el => el.classList.remove('active'));
            document.getElementById(tabId).classList.add('active');
            btn.classList.add('active');
        }
        function openExtraContent(title) {
            const modal = document.getElementById('extraModal');
            document.getElementById('extraTitle').textContent = title;
            const areaType = ['Elective 2','Elective 3'].includes(title) ? 'extra_unadded' : 'extra_added';
            const files = (window.novaSiteAssets || []).filter(f => f.area_type === areaType && f.item_name === title);
            const labels = {Lectures:'محاضرات',Summary:'ملخصات',Prelabs:'ملفات المعمل',Assignments:'تكليفات',Handouts:'مذكرات',Other:'ملفات أخرى'};
            const container = document.getElementById('extraContentContainer');
            const isSummary = file => file.category === 'Summary';
            const renderSection = (label, icon, sectionFiles, sectionClass) => {
                const content = sectionFiles.length ? `<div class="saved-grid">${sectionFiles.map(f => `<article class="saved-item"><div class="saved-item-head"><div class="saved-item-icon"><i class="fa-solid ${isAudioUrl(f.url)?'fa-headphones':'fa-file-pdf'}"></i></div><div class="saved-item-info"><div class="saved-item-title">${escapeHtml(f.title)} ${typeof medixFileBadge==='function'?medixFileBadge(f):''}</div><div class="saved-item-meta">${escapeHtml(labels[f.category]||f.category||'ملف')}</div></div></div><div class="saved-item-actions"><button type="button" onclick="openSiteAsset(decodeURIComponent('${enc(f.url)}'),decodeURIComponent('${enc(f.title)}'),decodeURIComponent('${enc(title)}'),'','${esc(f.category)}','${areaType}')">${isAudioUrl(f.url)?'تشغيل':'فتح الملف'}</button><button type="button" onclick="toggleSave(decodeURIComponent('${enc(f.url)}'),decodeURIComponent('${enc(f.title)}'),decodeURIComponent('${enc(title)}'),'','${esc(f.category)}','',null,'${areaType}')"><i class="fa-regular fa-star"></i> حفظ</button>${medixDownloadLink(f.url,f.title)}<a href="${escapeHtml(f.url)}" target="_blank" rel="noopener">فتح مباشر</a></div></article>`).join('')}</div>` : '<div class="no-files-msg">لا توجد ملفات</div>';
                return `<section class="block-card extra-library-section ${sectionClass}"><h3 class="file-section-title"><i class="fa-solid ${icon}" aria-hidden="true"></i> ${label}</h3>${content}</section>`;
            };
            container.innerHTML = '<div class="medix-category-sections">' +
                renderSection('المحاضرات', 'fa-chalkboard-user', files.filter(file => !isSummary(file)), 'extra-library-lectures') +
                renderSection('الملخصات', 'fa-layer-group', files.filter(isSummary), 'extra-library-summaries') + '</div>';
            modal.style.display = 'flex';
        }
        function openSiteAsset(url, title, subject, block, category, areaType) {
            if (isAudioUrl(url)) openAudioPlayer(url, title, subject, block || areaType, category, '');
            else openPDFViewer(url, title, subject, block || areaType, category, '');
        }

        const medixSubjectMotifs = {
            anatomy: '<path d="M80 36c-7-8-18-2-17 7 1 5 5 7 9 10l-28 35c-6-2-11-1-14 4-5 8 4 17 12 13 4-2 6-6 7-10l31-37c5 2 10 1 13-4 5-8-5-18-13-18z"/><path d="M48 91l30-37m-39 45 4 1m39-56 5 2"/>',
            biochemistry: '<path d="M43 30c0 28 49 31 49 58 0 11-11 18-24 23M92 30c0 28-49 31-49 58 0 11 11 18 24 23"/><path d="M46 39h43M53 50h28M55 72h27M47 84h43M50 99h35"/>',
            parasitology: '<path d="M30 76c8-23 29-29 40-18 13 13-13 24-8 35 7 16 33 3 42-16 5-11 4-25-3-36"/><path d="M33 70l8 5m-2-16 8 7m3-14 4 9m10-8-1 9m9-1-8 6m-3 19 8 2m-5 11 4-7m10 11-1-9m13 4-4-8m11-4-7-5m10-9-8-2"/>',
            pathology: '<path d="M67 34c18-4 37 10 40 29 3 18-11 37-28 42-20 5-40-7-44-26-4-19 11-41 32-45z"/><circle cx="69" cy="69" r="15"/><path d="M62 69c6-9 14-8 20-1m-32-15 6-4m30 35 7-5M47 83l6 5m37-42 6 6"/><circle cx="85" cy="49" r="3"/><circle cx="49" cy="70" r="3"/>',
            physiology: '<path d="M67 103C54 92 31 76 31 55c0-21 26-29 38-10 14-19 39-11 39 10 0 22-24 39-41 48z"/><path d="M24 70h25l8-15 10 30 12-35 10 20h25"/>',
            pharmacology: '<g transform="rotate(39 69 70)"><rect x="49" y="29" width="40" height="80" rx="20"/><path d="M49 69h40m-34-20c0-8 6-14 14-15m-15 47v8"/></g><path d="M92 99l8 7m1-15 9 4"/>',
            microbiology: '<g transform="rotate(-28 69 70)"><rect x="44" y="34" width="50" height="72" rx="25"/><path d="M44 48l-8-4m8 17-10-1m10 14-10 3m13 13-8 6m17 6-5 9m17-5-1 10m13-15 5 8m4-20 9 5m-3-20 10 2m-9-16 9-3m-17-11 6-8m-18 4 1-10m-14 12-4-9"/><path d="M58 49l9 8m12 12-7 8m-15 4 7 9"/></g>',
            histology: '<path d="M49 33l16 8 3 17-13 12-17-6-5-17zM80 34l17 7 6 17-12 12-18-5-5-16zM44 74l16-5 13 12-3 18-16 8-16-10zM80 76l17-6 13 12-3 17-16 8-15-11z"/><circle cx="50" cy="51" r="5"/><circle cx="85" cy="52" r="5"/><circle cx="53" cy="88" r="5"/><circle cx="92" cy="88" r="5"/>',
            community: '<circle cx="69" cy="45" r="10"/><circle cx="39" cy="66" r="8"/><circle cx="99" cy="66" r="8"/><path d="M52 74c0-12 7-19 17-19s17 7 17 19M26 91c0-11 5-17 13-17 7 0 11 4 13 10m34 0c2-6 7-10 13-10 8 0 14 6 14 17M43 101c8-8 17-12 26-12s19 4 27 12"/>',
            family: '<path d="M28 63l41-31 42 31M39 58v43h60V58"/><circle cx="58" cy="68" r="8"/><circle cx="81" cy="68" r="8"/><path d="M45 94c0-12 5-18 13-18 5 0 8 2 11 6 3-4 7-6 12-6 8 0 13 6 13 18m-36-9v13m23-13v13"/>'
        };
        function medixSubjectArt(id) {
            const motif = medixSubjectMotifs[id] || medixSubjectMotifs.physiology;
            return '<svg viewBox="0 0 138 136" class="medix-subject-svg" aria-hidden="true" fill="none">' +
                '<g class="medix-art-orbit" stroke="currentColor" stroke-width=".8"><circle cx="69" cy="69" r="54" opacity=".32"/><circle cx="69" cy="69" r="47" stroke-dasharray="1 4" opacity=".55"/><path d="M69 9v8m0 104v8M9 69h8m104 0h8" opacity=".65"/></g>' +
                '<g class="medix-art-motif" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">' + motif + '</g></svg>';
        }
        function renderCoreSubjects(filter = '') {
            const grid = document.getElementById('coreGrid');
            if (!grid) return;
            grid.replaceChildren();
            const filtered = coreSubjects.filter(s => s.name.toLowerCase().includes(filter.toLowerCase()));
            filtered.forEach(sub => {
                const progress = computeSubjectProgress(sub.name);
                const outer = document.createElement('div');
                outer.className = 'nova-card-outer';
                const card = document.createElement('a');
                card.href = '#subjectDetailSection';
                card.dataset.medixSubject = sub.name;
                card.setAttribute('aria-label', 'فتح مادة ' + sub.name);
                card.className = 'subject-card medix-subject-card';
                card.innerHTML = '<span class="medix-subject-cover"><span class="medix-cover-grid"></span>' +
                    medixSubjectArt(sub.id) + '<span class="medix-cover-index">' + String(coreSubjects.indexOf(sub) + 1).padStart(2,'0') + '</span></span>' +
                    '<span class="medix-subject-info"><span class="medix-subject-label">CORE SUBJECT</span><span class="medix-subject-name">' + sub.name + '</span>' +
                    '<span class="medix-subject-meta"><span>التقدم</span><b>' + progress + '%</b></span>' +
                    '<span class="medix-subject-track"><span style="width:' + progress + '%"></span></span></span>';
                outer.appendChild(card);
                grid.appendChild(outer);
            });
            if (!filtered.length) {
                const empty = document.createElement('p');
                empty.className = 'medix-core-empty';
                empty.textContent = 'لا توجد مواد مطابقة للبحث.';
                grid.appendChild(empty);
            }
        }

        function initCardTilt(){
            const root=document.getElementById('coreSection');
            if(!root||root.dataset.mxTilt||!matchMedia('(hover:hover) and (pointer:fine)').matches||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
            root.dataset.mxTilt='1';
            let current=null,frame=0,tx=0,ty=0,px=50,py=50,x=0,y=0,mx=50,my=50;
            function tick(){
                frame=0;if(!current)return;
                x+=(tx-x)*.2;y+=(ty-y)*.2;mx+=(px-mx)*.2;my+=(py-my)*.2;
                current.style.setProperty('--rx',x.toFixed(2)+'deg');current.style.setProperty('--ry',y.toFixed(2)+'deg');
                current.style.setProperty('--mx',mx.toFixed(2)+'%');current.style.setProperty('--my',my.toFixed(2)+'%');
                if(Math.abs(x-tx)+Math.abs(y-ty)+Math.abs(mx-px)+Math.abs(my-py)>.08)frame=requestAnimationFrame(tick);
                else if(tx===0&&ty===0)current=null;
            }
            function kick(){if(!frame)frame=requestAnimationFrame(tick);}
            function reset(){tx=ty=0;px=py=50;kick();}
            root.addEventListener('pointermove',e=>{
                const card=e.target.closest('.subject-card');if(!card)return;
                if(current!==card){if(current)current.removeAttribute('style');current=card;x=y=0;mx=my=50;}
                const r=card.getBoundingClientRect(),a=(e.clientX-r.left)/r.width,b=(e.clientY-r.top)/r.height;
                tx=(.5-b)*18;ty=(a-.5)*18;px=a*100;py=b*100;kick();
            },{passive:true});
            root.addEventListener('pointerout',e=>{if(current&&(!e.relatedTarget||!current.contains(e.relatedTarget)))reset();});
            window.addEventListener('blur',reset);
        }

        let _coreFilterTimer;
        function filterCoreSubjects(value) {
            clearTimeout(_coreFilterTimer);
            _coreFilterTimer = setTimeout(() => renderCoreSubjects(value), 120);
        }

        function openSubject(subjectName, options = {}) {
            if (!coreSubjects.some(subject => subject.name === subjectName)) return;
            currentSubject = subjectName;
            document.querySelectorAll('.section-content').forEach(el => el.classList.remove('active'));
            document.getElementById('subjectDetailSection').classList.add('active');
            document.getElementById('subjectDetailTitle').innerText = subjectName;
            if(!window.medixRestoringLastView)medixSaveLastView({section:'core',subject:subjectName,modal:null,view:{kind:'subject',subject:subjectName}});
            const container = document.getElementById('subjectBlocksContainer');
            container.innerHTML = '';
            document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
            document.querySelector('.tab-btn[onclick*="core"]')?.classList.add('active');
            if (!options.preserveScroll) medixScrollToSection('subjectDetailSection');
            if (!window.medixBlockStates) {
                const notice = document.createElement('div');
                notice.className = 'block-dash-card medix-subject-notice';
                const message = document.createElement('p');
                message.setAttribute('role', 'status');
                message.textContent = 'جارٍ تحميل البلوكات…';
                const retry = document.createElement('button');
                retry.type = 'button';
                retry.className = 'n2-btn';
                retry.textContent = 'إعادة المحاولة';
                retry.addEventListener('click', async () => {
                    retry.disabled = true;
                    message.textContent = 'جارٍ تحميل البلوكات…';
                    try {
                        if (typeof loadNOVAAdminFiles === 'function') {
                            const flight = mxContentFlight || loadNOVAAdminFiles();
                            let timeout;
                            try {
                                await Promise.race([flight, new Promise(resolve => {
                                    timeout = setTimeout(resolve, 12000);
                                })]);
                            } finally { clearTimeout(timeout); }
                            if (!window.medixBlockStates) {
                                flight.then(() => {
                                    if (window.medixBlockStates && notice.isConnected && currentSubject === subjectName)
                                        openSubject(subjectName, { preserveScroll: true });
                                }).catch(error => console.warn('MEDIX blocks:', error));
                            }
                        }
                        if (window.medixBlockStates) {
                            if (currentSubject === subjectName && document.getElementById('subjectDetailSection').classList.contains('active'))
                                openSubject(subjectName, { preserveScroll: true });
                            return;
                        }
                    } catch (error) { console.warn('MEDIX blocks:', error); }
                    message.textContent = 'تعذر تحميل البلوكات. تأكد من اتصال الإنترنت وحاول مجددًا.';
                    retry.disabled = false;
                });
                notice.append(message, retry);
                container.appendChild(notice);
                retry.click();
                return;
            }
            for (let i = 2; i <= 5; i++) {
                if(!mxBlockIsVisible('B'+i))continue;
                const blockStatus=mxBlockStatus('B'+i);
                if(blockStatus!=='open'){container.appendChild(mxLockedBlockCard(i,blockStatus));continue;}
                const stats = computeBlockStats(subjectName, i);
                const statusInfo = blockStatusLabels[stats.status];
                const card = document.createElement('div');
                card.className = 'block-dash-card';
                card.dataset.blockCode='B'+i;
                const pClass = stats.status === 'completed' ? 'completed' : (stats.status === 'not-started' ? 'not-started' : '');
                card.innerHTML = `
                    <div class="bd-header">
                        <div class="bd-title-block">
                            <div class="bd-block-name">B${i}</div>
                            <div class="bd-block-subtitle">${bSubtitles[i]}</div>
                        </div>
                        <span class="bd-status ${stats.status}"><i class="fa-solid ${statusInfo.icon}"></i> ${statusInfo.text}</span>
                    </div>
                    <div class="bd-progress-wrap">
                        <div class="bd-progress-meta"><span>ذاكرته ${stats.memorized}/${stats.total} · مراجعة ${stats.reviewed}/${stats.total}</span><strong>${stats.progress}%</strong></div>
                        <div class="bd-progress-track"><div class="bd-progress-fill ${pClass}" style="width:0%" data-target="${stats.progress}"></div></div>
                    </div>
                    <div class="bd-stats-row">
                        <div class="bd-stat"><i class="fa-solid fa-chalkboard-user"></i><span class="bd-stat-value">${stats.lectures}</span><span class="bd-stat-label">Lectures</span></div>
                        <div class="bd-stat"><i class="fa-solid fa-flask"></i><span class="bd-stat-value">${stats.prelabs}</span><span class="bd-stat-label">Prelabs</span></div>
                        <div class="bd-stat"><i class="fa-solid fa-book-bookmark"></i><span class="bd-stat-value">${stats.books}</span><span class="bd-stat-label">Book</span></div>
                        <div class="bd-stat"><i class="fa-solid fa-headphones"></i><span class="bd-stat-value">${stats.records}</span><span class="bd-stat-label">Records</span></div>
                        <div class="bd-stat"><i class="fa-solid fa-file-pen"></i><span class="bd-stat-value">${stats.pastExams}</span><span class="bd-stat-label">Past Exams</span></div>
                        <div class="bd-stat"><i class="fa-solid fa-user-md"></i><span class="bd-stat-value">${stats.doctor}</span><span class="bd-stat-label">Doctors&#39; Quistions</span></div>
                    </div>
                    <div class="bd-actions">
                        <a href="#" class="bd-action-btn data-action-btn" onclick="handleIconClick('${esc(subjectName)}','B${i}','Data'); return false;"><i class="fa-solid fa-database"></i> Data</a>
                        <a href="#" class="bd-action-btn summary-action-btn" onclick="handleIconClick('${esc(subjectName)}','B${i}','Summary'); return false;"><i class="fa-solid fa-layer-group"></i> Summary</a>
                        <a href="#" class="bd-action-btn records-action-btn" onclick="handleIconClick('${esc(subjectName)}','B${i}','Records'); return false;"><i class="fa-solid fa-headphones"></i> Records</a>
                        <a href="#" class="bd-action-btn doctor-action-btn" onclick="handleIconClick('${esc(subjectName)}','B${i}','From Doctor'); return false;"><i class="fa-solid fa-user-md"></i> Doctors&#39; Quistions</a>
                        <a href="#" class="bd-action-btn exams-action-btn" onclick="handleIconClick('${esc(subjectName)}','B${i}','Past Exams'); return false;"><i class="fa-solid fa-file-pen"></i> Past Exams</a>
                        <a href="#" class="bd-action-btn qb-action-btn" onclick="handleIconClick('${esc(subjectName)}','B${i}','Question Bank'); return false;"><i class="fa-solid fa-clipboard-question"></i> Question Bank</a>
                    </div>`;
                container.appendChild(card);
            }
            if (!container.children.length) {
                const empty = document.createElement('p');
                empty.className = 'no-files-msg';
                empty.textContent = 'لا توجد بلوكات متاحة حاليًا لهذه المادة.';
                container.appendChild(empty);
            }
            setTimeout(() => {
                container.querySelectorAll('.bd-progress-fill').forEach(fill => {
                    fill.style.width = (fill.dataset.target || '0') + '%';
                });
            }, 120);
        }

        function renderSubjectFileSection(subject, bBlock, type, subType, label, icon, sectionClass) {
            let files = [];
            try {
                if (type === 'Data') files = subjectFiles[subject]?.[bBlock]?.['Data']?.[subType] || [];
                else if (type === 'Lecture Records') files = [...(subjectFiles[subject]?.[bBlock]?.[type] || []), ...(subjectFiles[subject]?.[bBlock]?.Data?.Records || [])];
                else files = subjectFiles[subject]?.[bBlock]?.[type] || [];
            } catch (e) { files = []; }
            files = Array.isArray(files) ? files.filter(file => file && typeof file.url === 'string' && file.url) : [];
            if(type==='Data'&&subType==='Book')files=files.slice(0,1);
            let itemsHTML = '';
            if (files.length === 0) {
                itemsHTML = `<div class="no-files-msg">لا توجد ملفات</div>`;
            } else {
                files.forEach((file) => {
                    const isRecord = file.__novaRecord === true || type === 'Lecture Records' || type === 'Prelab Records' || (type === 'Data' && subType === 'Records');
                    const isTelegram = isRecord && isTelegramPostUrl(file.url);
                    const isAudio = isRecord ? isAudioUrl(file.url) : isAudioUrl(file.url);
                    const fileIcon = isRecord ? (isTelegram ? 'fa-brands fa-telegram' : 'fa-headphones') : isAudio ? 'fa-music' : isMedixImageUrl(file.url) ? 'fa-image' : 'fa-file-pdf';
                    const saved = isSaved(file.url);
                    const st = getFileStatus(file.url);
                    itemsHTML += `
                        <div class="file-item">
                            <span class="file-name"><i class="${isTelegram ? '' : 'fa-solid '}${fileIcon}"></i><span class="subject-file-title"><span class="subject-file-title-text" dir="auto">${escapeHtml(file.name)}</span>${typeof medixFileBadge === 'function' ? medixFileBadge(file) : ''}</span></span>
                            <div class="file-actions">
                                <div class="subject-file-open-actions">${isRecord
                                    ? `<a href="#" onclick="openNOVARecord(decodeURIComponent('${enc(file.url)}'), decodeURIComponent('${enc(file.name)}'), decodeURIComponent('${enc(subject)}'), decodeURIComponent('${enc(bBlock)}'), decodeURIComponent('${enc(type)}'), decodeURIComponent('${enc(subType || '')}')); return false;" title="فتح التسجيل"><i class="fa-solid fa-play"></i> فتح التسجيل</a>`
                                    : isAudio
                                    ? `<a href="#" onclick="openAudioPlayer(decodeURIComponent('${enc(file.url)}'), decodeURIComponent('${enc(file.name)}'), decodeURIComponent('${enc(subject)}'), decodeURIComponent('${enc(bBlock)}'), decodeURIComponent('${enc(type)}'), decodeURIComponent('${enc(subType || '')}')); return false;" title="تشغيل"><i class="fa-solid fa-play"></i> تشغيل</a>`
                                    : `<a href="#" onclick="openPDFViewer(decodeURIComponent('${enc(file.url)}'), decodeURIComponent('${enc(file.name)}'), decodeURIComponent('${enc(subject)}'), decodeURIComponent('${enc(bBlock)}'), decodeURIComponent('${enc(type)}'), decodeURIComponent('${enc(subType || '')}'), event); return false;" title="فتح في MEDIX"><i class="fa-solid fa-book-open"></i> فتح</a>`
                                }
                                ${isTelegram ? '' : medixDownloadLink(file.url,file.name)}</div>
                                <div class="subject-file-state-actions"><button class="status-btn memorized ${st.memorized ? 'active' : ''}" onclick="toggleFileStatus(decodeURIComponent('${enc(file.url)}'),'memorized',event)" title="ذاكرته؟" aria-pressed="${!!st.memorized}">
                                    <i class="fa-${st.memorized ? 'solid' : 'regular'} fa-square-check"></i><span>ذاكرته</span>
                                </button>
                                <button class="status-btn reviewed ${st.reviewed ? 'active' : ''}" onclick="toggleFileStatus(decodeURIComponent('${enc(file.url)}'),'reviewed',event)" title="راجعته؟" aria-pressed="${!!st.reviewed}">
                                    <i class="fa-${st.reviewed ? 'solid' : 'regular'} fa-square-check"></i><span>راجعته</span>
                                </button>
                                <button class="save-btn ${saved ? 'saved' : ''}" onclick="toggleSave(decodeURIComponent('${enc(file.url)}'), decodeURIComponent('${enc(file.name)}'), decodeURIComponent('${enc(subject)}'), decodeURIComponent('${enc(bBlock)}'), decodeURIComponent('${enc(type)}'), decodeURIComponent('${enc(subType || '')}'), event)" title="${saved ? 'إزالة من المحفوظات' : 'حفظ'}" aria-pressed="${!!saved}">
                                    <i class="fa-${saved ? 'solid' : 'regular'} fa-star"></i>
                                </button></div>
                            </div>
                        </div>`;
                });
            }
            const cls = sectionClass ? `file-section-${sectionClass}` : '';
            const [sectionTitle,sectionSubtitle]=label.split(" · ");
            return `<div class="block-card ${cls}" style="margin-bottom:1rem;"><div class="file-section-title"><i class="fa-solid ${icon}"></i><span class="subject-file-heading-text"><strong>${escapeHtml(sectionTitle)}</strong>${sectionSubtitle?`<small dir="auto">${escapeHtml(sectionSubtitle)}</small>`:""}</span><span class="subject-file-count" aria-label="${files.length} ملف">${files.length}</span></div>${itemsHTML}</div>`;
        }

        function renderSubjectModalContent(subject, b, type) {
            let contentHTML = '';
            if (type === 'Data') {
                contentHTML = `<div class="subject-data-sections subject-identity-sections" style="margin-bottom:1rem;">
                    ${renderSubjectFileSection(subject, b, 'Data', 'Lectures', 'Lectures', 'fa-chalkboard-user', 'lectures')}
                    ${renderSubjectFileSection(subject, b, 'Data', 'Prelabs', 'Prelabs', 'fa-flask', 'prelabs')}
                    ${renderSubjectFileSection(subject, b, 'Data', 'Book', 'Book', 'fa-book-bookmark', 'book')}
                </div>`;
            } else if (type === 'Summary') {
                contentHTML = '<div class="medix-category-sections subject-identity-sections subject-summary-sections">' +
                    renderSubjectFileSection(subject, b, 'Summary', null, 'Lecture summary', 'fa-layer-group', 'summary') +
                    renderSubjectFileSection(subject, b, 'Prelab Summary', null, 'Prelab summary', 'fa-flask', 'prelabs') + '</div>';
            } else if (type === 'Records') {
                contentHTML = '<div class="medix-category-sections subject-identity-sections subject-record-sections">' + renderSubjectFileSection(subject,b,'Lecture Records',null,'تسجيلات المحاضرات · Lecture recordings','fa-headphones','lecture-records') + renderSubjectFileSection(subject,b,'Prelab Records',null,'تسجيلات البريلاب · Prelab recordings','fa-microphone','prelab-records') + '</div>';
            } else if (type === 'Question Bank') {
                contentHTML = `<div class="subject-identity-sections" style="margin-bottom:1rem;">${renderSubjectFileSection(subject, b, 'Question Bank', null, 'Question Bank · بنك الأسئلة', 'fa-clipboard-question', 'questionbank')}</div>`;
            } else {
                const icon = type === 'From Doctor' ? 'fa-user-md' : 'fa-file-pen';
                const label = type === 'From Doctor' ? 'Doctors\' Quistions' : 'امتحانات سابقة';
                const sectionClass = type === 'From Doctor' ? 'doctor' : 'exams';
                contentHTML = `<div class="subject-identity-sections" style="margin-bottom:1rem;">${renderSubjectFileSection(subject, b, type, null, label, icon, sectionClass)}</div>`;
            }
            return contentHTML;
        }

        function handleIconClick(subject, b, type) {
            if(!mxBlockCanOpen(b))return false;
            document.querySelectorAll('.modal').forEach(m => { if (m.id !== 'audioPlayerModal' && m.id !== 'pdfViewerModal') m.style.display = 'none'; });
            currentSubjectModal = { subject, b, type, subType: '' };
            if(!window.medixRestoringLastView)medixSaveLastView({section:'core',subject,modal:{block:b,type},view:{kind:'category',subject,block:b,type}});
            const modal = document.createElement('div');
            modal.className = 'modal';
            modal.style.display = 'flex';
            modal.id = 'dynamicSubjectModal';
            const contentHTML = renderSubjectModalContent(subject, b, type);
            modal.innerHTML = `<div class="modal-content subject-modal-panel" role="dialog" aria-modal="true" aria-label="${escapeHtml(subject+' - '+b+' - '+type)}">
                <div class="subject-modal-header">
                    <div class="subject-modal-heading">
                        <div class="subject-modal-context"><span class="subject-modal-block">${escapeHtml(b)}</span><span class="subject-modal-kind">${escapeHtml(type)}</span></div>
                        <h2 class="subject-modal-title" dir="auto">${escapeHtml(subject)}</h2>
                    </div>
                    <div class="subject-modal-controls">
                        <button type="button" class="refresh-btn" onclick="refreshSubjectModal()" title="تحديث" aria-label="تحديث"><i class="fa-solid fa-rotate" aria-hidden="true"></i><span>تحديث</span></button>
                        <button type="button" class="close-btn" onclick="closeDynamicSubjectModal()" title="إغلاق" aria-label="إغلاق"><i class="fa-solid fa-xmark" aria-hidden="true"></i><span>إغلاق</span></button>
                    </div>
                </div>
                <div class="subject-modal-body">${contentHTML}</div>
            </div>`;
            document.body.appendChild(modal);
            modal.addEventListener('click', function(e) { if (e.target === this) closeDynamicSubjectModal(); });
            return false;
        }

        function closeDynamicSubjectModal(){
            const modal=document.getElementById('dynamicSubjectModal');
            if(modal)modal.remove();
            const subject=String(currentSubjectModal?.subject||currentSubject||'').trim();
            if(subject)medixSaveLastView({section:'core',subject,modal:null,view:{kind:'subject',subject}});
        }

        function refreshSubjectModal() {
            const modal = document.getElementById('dynamicSubjectModal');
            if (!modal) return;
            const scroller = modal.querySelector('.subject-modal-body');
            const _scrollTop = scroller ? scroller.scrollTop : 0;
            const { subject, b, type } = currentSubjectModal;
            if (!subject || !b || !type) return;
            const contentHTML = renderSubjectModalContent(subject, b, type);
            const contentDiv = modal.querySelector('.subject-modal-body');
            if (contentDiv) contentDiv.innerHTML = contentHTML;
            if (scroller) scroller.scrollTop = _scrollTop;
        }

        function medixScrollToSection(sectionId, focus = true) {
            const section = document.getElementById(sectionId);
            const title = section?.querySelector('.section-title');
            const scroll = () => {
                if (document.scrollingElement) document.scrollingElement.scrollTop = 0;
                window.scrollTo(0, 0);
            };
            scroll();
            if (focus && title) {
                title.setAttribute('tabindex', '-1');
                try { title.focus({ preventScroll: true }); } catch (_) { title.focus(); }
            }
            requestAnimationFrame(scroll);
        }
        function backToCore() {
            document.querySelectorAll('.section-content').forEach(el => el.classList.remove('active'));
            document.getElementById('coreSection').classList.add('active');
            document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
            const coreTab = document.querySelector('.tab-btn[onclick*="core"]');
            if (coreTab) coreTab.classList.add('active');
            medixScrollToSection('coreSection');
        }


/* Restore the student's last workspace after Super Refresh or a normal reload. */
window.medixRestoringLastView=false;
function medixLastViewKey(){return 'medix_last_view:'+getUserKey();}
function medixSaveLastView(patch={}){
 try{
  const key=medixLastViewKey(),old=JSON.parse(localStorage.getItem(key)||'{}');
  const active=document.querySelector('.section-content.active');
  const sectionMap={home:'homeSection',core:'coreSection',subjectDetailSection:'core',extra:'extraSection',portfolio:'portfolioSection',saved:'savedSection',studentCard:'studentCardSection',other:'otherSection'};
  const inferred=sectionMap[active?.id];
  const section=patch.section||inferred||old.section||'home';
  const state={...old,section,subject:patch.subject===undefined?old.subject:patch.subject,modal:patch.modal===undefined?old.modal:patch.modal,view:patch.view===undefined?old.view:patch.view,scrollY:window.scrollY||document.documentElement.scrollTop||0,updatedAt:Date.now()};
  if(section!=='core'){state.subject=null;state.modal=null;state.view={kind:'section',section};}
  localStorage.setItem(key,JSON.stringify(state));
 }catch(e){console.debug('MEDIX last view save skipped',e);}
}
window.medixPendingViewerRestore=null;
function medixRestoreLastView(){
 let state=null;
 try{state=JSON.parse(localStorage.getItem(medixLastViewKey())||'null')}catch(_){}
 const allowed=['home','core','extra','portfolio','saved','studentCard','other'];
 const section=allowed.includes(state?.section)?state.section:'home';
 const subject=String(state?.subject||'').trim();
 const view=state?.view&&typeof state.view==='object'?state.view:null;
 const categoryView=view?.kind==='category'?view:(state?.modal&&subject?{kind:'category',subject,block:state.modal.block,type:state.modal.type}:null);
 window.medixRestoringLastView=true;
 try{
  const tab=document.querySelector('.tab-btn[onclick*="'+section+'"]');
  showSection(section,tab||null,{immediate:true,preserveScroll:true});
  if(section==='core'&&subject&&Array.isArray(coreSubjects)&&coreSubjects.some(x=>x.name===subject)){
   window.medixPendingViewerRestore={subject,state,categoryView,createdAt:Date.now()};
   openSubject(subject,{preserveScroll:true});
  }
  const y=Math.max(0,Number(state?.scrollY)||0);
  window.scrollTo({top:y,behavior:'instant'});
 }catch(e){
  console.warn('MEDIX last view restore failed',e);
  window.medixPendingViewerRestore=null;
  showSection('home',document.querySelector('.tab-btn[onclick*="home"]'),{immediate:true,preserveScroll:true});
 }finally{window.medixRestoringLastView=false;}
}
// Final safety snapshot: persist the exact visible workspace immediately before a page reload.
window.addEventListener('pagehide',function(){
 try{
  const modal=document.getElementById('dynamicSubjectModal');
  const visible=!!modal&&getComputedStyle(modal).display!=='none'&&modal.getClientRects().length>0;
  if(visible&&currentSubjectModal?.subject&&currentSubjectModal?.b&&currentSubjectModal?.type){
   medixSaveLastView({
    section:'core',
    subject:currentSubjectModal.subject,
    modal:{block:currentSubjectModal.b,type:currentSubjectModal.type},
    view:{kind:'category',subject:currentSubjectModal.subject,block:currentSubjectModal.b,type:currentSubjectModal.type}
   });
   return;
  }
  const detail=document.getElementById('subjectDetailSection');
  if(detail?.classList.contains('active')&&currentSubject){
   medixSaveLastView({section:'core',subject:currentSubject,modal:null,view:{kind:'subject',subject:currentSubject}});
  }
 }catch(error){console.debug('MEDIX final workspace snapshot skipped:',error);}
},{capture:true});
function medixRestorePendingViewer(){
 const pending=window.medixPendingViewerRestore;
 if(!pending||pending.restoring)return;
 const {subject,categoryView}=pending;
 if(!Array.isArray(coreSubjects)||!coreSubjects.some(x=>x.name===subject))return;
 if(!window.medixBlockStates){
  if(!pending.retryTimer&&Date.now()-pending.createdAt<20000)pending.retryTimer=setTimeout(()=>{pending.retryTimer=null;medixRestorePendingViewer();},250);
  return;
 }
 // Only reopen a category/list view explicitly saved as the active view.
 // nova_last_opened is history for the dashboard, never a restoration command.
 if(!categoryView||categoryView.kind!=='category'){
  window.medixPendingViewerRestore=null;
  return;
 }
 const block=String(categoryView.block||'').trim();
 const type=String(categoryView.type||'').trim();
 if(!block||!type){window.medixPendingViewerRestore=null;return;}
 if(typeof mxBlockCanOpen==='function'&&!mxBlockCanOpen(block)){
  if(!pending.retryTimer&&Date.now()-pending.createdAt<20000)pending.retryTimer=setTimeout(()=>{pending.retryTimer=null;medixRestorePendingViewer();},500);
  return;
 }
 pending.restoring=true;
 try{
  openSubject(subject,{preserveScroll:true});
  handleIconClick(subject,block,type);
  // Do not mark restoration complete unless the requested list modal actually exists.
  const restoredModal=document.getElementById('dynamicSubjectModal');
  if(!restoredModal||restoredModal.style.display==='none'){
   pending.restoring=false;
   if(Date.now()-pending.createdAt<20000&&!pending.retryTimer)
    pending.retryTimer=setTimeout(()=>{pending.retryTimer=null;medixRestorePendingViewer();},500);
   return;
  }
  window.medixPendingViewerRestore=null;
 }catch(e){
  console.warn('MEDIX category view restore failed:',e);
  pending.restoring=false;
  if(Date.now()-pending.createdAt<20000&&!pending.retryTimer)pending.retryTimer=setTimeout(()=>{pending.retryTimer=null;medixRestorePendingViewer();},500);
 }
}

        function showSection(section, btnElement, options = {}) {
            const loader = document.getElementById('globalLoader');
            if (loader) loader.style.display = 'block';
            const applySection = () => {
              try {
                document.querySelectorAll('.section-content').forEach(el => el.classList.remove('active'));
                const sectionMap = {
                    'home': 'homeSection', 'core': 'coreSection',
                    'extra': 'extraSection', 'portfolio': 'portfolioSection', 'saved': 'savedSection', 'studentCard': 'studentCardSection', 'other': 'otherSection'
                };
                const targetId = sectionMap[section] || 'homeSection';
                const target = document.getElementById(targetId);
                if (target) target.classList.add('active');
                if (section === 'core') {
                    document.getElementById('subjectDetailSection').classList.remove('active');
                    renderCoreSubjects();
                }
                if (section === 'home') n2Home();
                if (section === 'saved') renderSavedSection();
                if (section === 'other') renderTimer();
                if (section === 'other' && typeof rpZEAWYtiB6bJ16NuLbGCc6CZ6jJdKfb63 === 'function') { rpZEAWYtiB6bJ16NuLbGCc6CZ6jJdKfb63(); renderMedixCalendar(); renderMedixRecent(); }
                if (section === 'studentCard') loadStudentCard();
                if(!window.medixRestoringLastView)medixSaveLastView({section,subject:null,modal:null,view:{kind:'section',section}});
                document.querySelector('.user-badge')?.setAttribute('aria-current', section === 'studentCard' ? 'page' : 'false');
                document.querySelectorAll('.tab-btn').forEach(btn => btn.classList.remove('active'));
                if (btnElement) btnElement.classList.add('active');
                else {
                    const tab = document.querySelector(`.tab-btn[onclick*="${section}"]`);
                    if (tab) tab.classList.add('active');
                }
                if(!options.preserveScroll)medixScrollToSection(targetId);
              } finally {
                if (loader) loader.style.display = 'none';
              }
            };
            if(options.immediate)applySection();
            else requestAnimationFrame(applySection);
        }

        const portfolioPhone = window.matchMedia('(max-width:700px) and (min-height:520px)');
        function alignPortfolioClose(button) {
            const panel = document.querySelector('#portfolioModal > .modal-content');
            const row = panel.querySelector('.pf-hero-left');
            if (portfolioPhone.matches && row) row.appendChild(button);
            else panel.prepend(button);
        }
        function syncPortfolioLayout() {
            const button = document.querySelector('#portfolioModal .close-btn');
            if (button) alignPortfolioClose(button);
        }
        if (portfolioPhone.addEventListener) portfolioPhone.addEventListener('change', syncPortfolioLayout);
        else portfolioPhone.addListener(syncPortfolioLayout);
        function renderPortfolioContent(blockName, content) {
            const data = portfolioFiles[blockName] || {};
            const siteFiles = (window.novaSiteAssets || []).filter(f => f.area_type === 'portfolio' && f.block_code === blockName);
            // Uploaded files use the same sections as the original portfolio files.
            const uploaded = category => siteFiles.filter(f => f.category === category)
                .map(f => ({...f, name: f.title, __uploaded: true}));
            const emptyUploads = uploaded('general_empty'), filledUploads = uploaded('general_filled');
            const emptyFiles = emptyUploads.length ? emptyUploads : [data.general_empty].filter(Boolean);
            const filledFiles = filledUploads.length ? filledUploads : [data.general_filled].filter(Boolean);
            const unsolvedFiles = [...(data.formative_unsolved || []), ...uploaded('formative_unsolved')];
            const solvedFiles = [...(data.formative_solved || []), ...uploaded('formative_solved')];
            const incisionFiles = [...(data.incision || []), ...uploaded('incision')];
            const otherFiles = siteFiles.filter(f => !['general_empty','general_filled','formative_unsolved','formative_solved','incision'].includes(f.category));
            const totalFiles = emptyFiles.length + filledFiles.length + unsolvedFiles.length
                             + solvedFiles.length + incisionFiles.length + otherFiles.length;

            function uploadedSave(file) {
                return file.__uploaded ? `<a href="#" onclick="toggleSave(decodeURIComponent('${enc(file.url)}'),decodeURIComponent('${enc(file.name)}'),'Portfolio','${esc(blockName)}','Portfolio',decodeURIComponent('${enc(file.category)}'),event,'portfolio');return false" class="pf-action-btn" title="حفظ"><i class="fa-regular fa-star"></i></a>` : '';
            }

            function renderTemplateCard(file, labelText, icon, typeClass) {
                if (!file) {
                    return `<div class="pf-template-card ${typeClass}" style="opacity:0.65;">
                        <div class="pf-template-icon"><i class="fa-solid ${icon}"></i></div>
                        <div class="pf-template-info">
                            <div class="pf-template-label">${labelText}</div>
                            <div class="pf-template-name" style="opacity:0.55;">غير متوفر</div>
                        </div>
                    </div>`;
                }
                return `<div class="pf-template-card ${typeClass}">
                    <div class="pf-template-icon"><i class="fa-solid ${icon}"></i></div>
                    <div class="pf-template-info">
                        <div class="pf-template-label">${labelText}</div>
                        <div class="pf-template-name">${escapeHtml(file.name)}</div>
                        <div class="pf-template-actions">
                            <a href="#" onclick="openPortfolioFile('${esc(blockName)}', decodeURIComponent('${enc(file.url)}'), event); return false;" class="pf-action-btn"><i class="fa-regular fa-eye"></i> فتح</a>
                            ${medixDownloadLink(file.url,file.name,'pf-action-btn')}
                            ${uploadedSave(file)}
                        </div>
                    </div>
                </div>`;
            }

            function renderFileList(files) {
                if (!files.length) {
                    return `<div class="pf-empty"><i class="fa-regular fa-folder-open"></i>لا توجد ملفات</div>`;
                }
                return `<ul class="pf-file-list">${files.map(f => `
                    <li class="pf-file-item">
                        <span class="pf-file-icon"><i class="fa-solid fa-file-pdf"></i></span>
                        <span class="pf-file-name" title="${escapeHtml(f.name)}">${escapeHtml(f.name)}</span>
                        <span class="pf-file-actions">
                            <a href="#" onclick="openPortfolioFile('${esc(blockName)}', decodeURIComponent('${enc(f.url)}'), event); return false;" class="pf-action-btn" title="فتح في MEDIX"><i class="fa-regular fa-eye"></i></a>
                            ${medixDownloadLink(f.url,f.name,'pf-action-btn',true)}
                            ${uploadedSave(f)}
                        </span>
                    </li>
                `).join('')}</ul>`;
            }

            const blockSubs = Object.fromEntries(Object.entries(bSubtitles).map(([n, name]) => ['B' + n, name]));
            const blockSub = blockSubs[blockName] || 'Portfolio';

            let html = '';
            html += `
                <div class="pf-hero">
                    <div class="pf-hero-inner">
                        <div class="pf-hero-left">
                            <div class="pf-hero-badge">${blockName}</div>
                            <div class="pf-hero-text">
                                <h2>Portfolio ${blockName}</h2>
                                <p>${blockSub} · ملفات البورتفوليو الكاملة</p>
                            </div>
                        </div>
                        <div class="pf-hero-stats">
                            <span class="pf-stat-chip"><i class="fa-solid fa-file-pdf"></i> ${totalFiles} ملف</span>
                            <span class="pf-stat-chip"><i class="fa-solid fa-scissors"></i> ${incisionFiles.length} Incision</span>
                            <span class="pf-stat-chip"><i class="fa-regular fa-file-lines"></i> ${unsolvedFiles.length + solvedFiles.length} Formative</span>
                        </div>
                    </div>
                </div>
            `;
            html += `<div class="pf-body">`;
            html += `
                <div class="pf-section">
                    <div class="pf-section-head">
                        <div class="pf-section-icon"><i class="fa-regular fa-file-pdf"></i></div>
                        <div class="pf-section-title-wrap">
                            <div class="pf-section-title">شكل البورتفوليو</div>
                            <div class="pf-section-sub">Portfolio Templates — فاضي ومليان</div>
                        </div>
                        <span class="pf-section-count">${emptyFiles.length + filledFiles.length} ملف</span>
                    </div>
                    <div class="pf-templates-grid">
                        <div class="pf-template-group">${(emptyFiles.length ? emptyFiles : [null]).map(f => renderTemplateCard(f, 'Empty · فاضي', 'fa-file', 'empty-template')).join('')}</div>
                        <div class="pf-template-group">${(filledFiles.length ? filledFiles : [null]).map(f => renderTemplateCard(f, 'Filled · مليان', 'fa-file-circle-check', 'filled-template')).join('')}</div>
                    </div>
                </div>
            `;
            html += `
                <div class="pf-section">
                    <div class="pf-section-head">
                        <div class="pf-section-icon"><i class="fa-solid fa-scissors"></i></div>
                        <div class="pf-section-title-wrap">
                            <div class="pf-section-title">اسئلة Incision</div>
                            <div class="pf-section-sub">Incision Questions</div>
                        </div>
                        <span class="pf-section-count">${incisionFiles.length} ملف</span>
                    </div>
                    ${renderFileList(incisionFiles)}
                </div>
            `;
            html += `
                <div class="pf-section">
                    <div class="pf-section-head">
                        <div class="pf-section-icon"><i class="fa-regular fa-file-lines"></i></div>
                        <div class="pf-section-title-wrap">
                            <div class="pf-section-title">اسئلة Formative</div>
                            <div class="pf-section-sub">Formative Questions — بدون حل / محلول</div>
                        </div>
                        <span class="pf-section-count">${unsolvedFiles.length + solvedFiles.length} ملف</span>
                    </div>
                    <div class="pf-split-grid">
                        <div class="pf-split-col unsolved-col">
                            <div class="pf-split-head unsolved"><i class="fa-regular fa-circle-question"></i><span>بدون حل</span><span class="pf-split-count">${unsolvedFiles.length}</span></div>
                            ${renderFileList(unsolvedFiles)}
                        </div>
                        <div class="pf-split-col solved-col">
                            <div class="pf-split-head solved"><i class="fa-regular fa-circle-check"></i><span>محلول</span><span class="pf-split-count">${solvedFiles.length}</span></div>
                            ${renderFileList(solvedFiles)}
                        </div>
                    </div>
                </div>
            `;
            if (otherFiles.length) {
                const grouped = new Map();
                otherFiles.forEach(f => { if (!grouped.has(f.category)) grouped.set(f.category, []); grouped.get(f.category).push(f); });
                const labels = {general_empty:'Portfolio فاضي',general_filled:'Portfolio مليان',formative_unsolved:'Formative غير محلول',formative_solved:'Formative محلول',incision:'Incision'};
                html += `<div class="pf-section"><div class="pf-section-head"><div class="pf-section-icon"><i class="fa-solid fa-cloud-arrow-down"></i></div><div class="pf-section-title-wrap"><div class="pf-section-title">ملفات أخرى</div></div><span class="pf-section-count">${otherFiles.length} ملف</span></div>`;
                for (const [category, files] of grouped) html += `<div class="pf-split-col" style="margin:12px 0"><div class="pf-split-head solved"><i class="fa-regular fa-folder-open"></i><span>${escapeHtml(labels[category]||category)}</span><span class="pf-split-count">${files.length}</span></div><ul class="pf-file-list">${files.map(f => `<li class="pf-file-item"><span class="pf-file-icon"><i class="fa-solid ${isAudioUrl(f.url)?'fa-headphones':'fa-file-pdf'}"></i></span><span class="pf-file-name" title="${escapeHtml(f.title)}">${escapeHtml(f.title)} ${typeof medixFileBadge==='function'?medixFileBadge(f):''}</span><span class="pf-file-actions"><a href="#" onclick="openPortfolioFile('${esc(blockName)}',decodeURIComponent('${enc(f.url)}'),event);return false" class="pf-action-btn" title="فتح"><i class="fa-regular fa-eye"></i></a>${medixDownloadLink(f.url,f.title,'pf-action-btn',true)}<a href="${escapeHtml(f.url)}" target="_blank" rel="noopener" class="pf-action-btn" title="فتح مباشر"><i class="fa-solid fa-arrow-up-right-from-square"></i></a><a href="#" onclick="toggleSave(decodeURIComponent('${enc(f.url)}'),decodeURIComponent('${enc(f.title)}'),'Portfolio','${esc(blockName)}','Portfolio',decodeURIComponent('${enc(f.category)}'),event,'portfolio');return false" class="pf-action-btn" title="حفظ"><i class="fa-regular fa-star"></i></a></span></li>`).join('')}</ul></div>`;
                html += `</div>`;
            }
            html += `</div>`;
            const closeButton = document.querySelector('#portfolioModal .close-btn');
            content.innerHTML = html;
            alignPortfolioClose(closeButton);
        }
        function openPortfolioBlock(blockName) {
            if(!mxBlockCanOpen(blockName))return;
            currentPortfolioBlock = blockName;
            const modal = document.getElementById('portfolioModal');
            renderPortfolioContent(blockName, document.getElementById('portfolioContent'));
            modal.style.display = 'flex';
            const scroller = document.getElementById('portfolioContent');
            if (scroller) scroller.scrollTop = 0;
        }
        function collectPortfolioFiles(blockName) {
            const data = portfolioFiles[blockName] || {};
            const out = [];
            const siteFiles = (window.novaSiteAssets || []).filter(f => f.area_type === 'portfolio' && f.block_code === blockName);
            if (data.general_empty && !siteFiles.some(f => f.category === 'general_empty')) out.push(data.general_empty);
            if (data.general_filled && !siteFiles.some(f => f.category === 'general_filled')) out.push(data.general_filled);
            (data['formative_unsolved'] || []).forEach(f => out.push(f));
            (data['formative_solved']   || []).forEach(f => out.push(f));
            (data['incision']           || []).forEach(f => out.push(f));
            siteFiles.forEach(f => out.push({name:f.title,url:f.url,category:f.category,areaType:'portfolio'}));
            return out;
        }
        function openPortfolioFile(blockName, url, event) {
            if(!mxBlockCanOpen(blockName))return;
            if (event) { event.preventDefault(); event.stopPropagation(); }
            const list = collectPortfolioFiles(blockName);
            const file = list.find(f => f.url === url) || { name: String(url).split('/').pop(), url };
            if (isAudioUrl(url)) {
                openAudioPlayer(url, file.name, 'Portfolio', blockName, 'Portfolio', file.category||'');
            } else {
                openPDFViewerWithList(url, file.name, 'Portfolio', blockName, 'Portfolio', file.category||'', list);
            }
        }

        function togglePassword(inputId, btn) {
            const input = document.getElementById(inputId);
            const icon = btn.querySelector("i");
            if (input.type === "password") {
                input.type = "text";
                icon.className = "fa-regular fa-eye-slash";
                btn.classList.add("toggled");
            } else {
                input.type = "password";
                icon.className = "fa-regular fa-eye";
                btn.classList.remove("toggled");
            }
        }
        function shakeField(fieldEl) {
            if (!fieldEl) return;
            fieldEl.classList.remove("error");
            void fieldEl.offsetHeight;
            fieldEl.classList.add("error");
            setTimeout(() => fieldEl.classList.remove("error"), 550);
        }
        function animateLoginDots(input, success) {
            const field = input.parentElement;
            const count = input.value.length;
            if (!count || !input.animate) return;
            const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
            const css = getComputedStyle(input);
            const right = parseFloat(css.paddingRight) + input.clientLeft;
            const width = input.clientWidth - right - Math.max(44, parseFloat(css.paddingLeft));
            if (width < 32) return;
            const layer = document.createElement("span");
            layer.setAttribute("aria-hidden", "true");
            layer.style.cssText = "position:absolute;inset:0;pointer-events:none;overflow:hidden;border-radius:inherit;z-index:1";
            const mask = document.createElement("style");
            mask.textContent = "#loginPassword.mx-masked{color:transparent!important;-webkit-text-fill-color:transparent!important;caret-color:transparent!important;text-shadow:none!important}";
            layer.append(mask);
            field.append(layer);
            input.classList.add("mx-masked");
            let timer;
            function clean() {
                clearTimeout(timer);
                input.classList.remove("mx-masked");
                layer.remove();
                input.removeEventListener("input", clean);
                field.removeEventListener("pointerdown", clean);
            }
            input.addEventListener("input", clean);
            field.addEventListener("pointerdown", clean);
            timer = setTimeout(clean, success ? 10000 : 890);
            if (!success) {
                input.value = "";
                input.focus({preventScroll:true});
            }
            try {
                const center = input.offsetWidth / 2;
                const start = input.offsetWidth - right;
                const pitch = parseFloat(css.fontSize) * .56;
                const n = Math.min(count, Math.floor(width / pitch), 64);
                const point = (x,y,scale=1) => "translate3d("+x+"px,"+y+"px,0) scale("+scale+")";
                function part(style) {
                    const el = document.createElement("span");
                    el.style.cssText = "position:absolute;left:0;top:50%;border-radius:50%;" + style;
                    layer.append(el);
                    return el;
                }
                const green = "#41df91", red = "#ff7676";
                const rail = part("height:2px;left:12px;right:12px;top:auto;bottom:5px;background:"+(success?green:red)+";box-shadow:0 0 8px currentColor;color:"+(success?green:red));
                if (!reduced) {
                    rail.animate([{transform:"scaleX(.1)",opacity:0},{transform:success?"scaleX(1)":"rotate(-2deg)",opacity:1,offset:.12},{transform:success?"none":"rotate(-2deg)",opacity:1,offset:.75},{opacity:0}],{duration:success?680:855,fill:"both"});
                    const y = input.offsetHeight/2 - 9;
                    for (let i=0;i<n;i++) {
                        const x = start - (i+.5)*pitch;
                        const dot = part("width:6px;height:6px;margin:-3px;background:"+css.color);
                        const delay = (n-1-i)/Math.max(n-1,1);
                        if (success) {
                            dot.animate([
                                {transform:point(x,0)},
                                {transform:point((x+center)/2,-6),background:green,offset:.45},
                                {transform:point(center,0,.5),background:green}
                            ],{duration:305,delay:delay*72,easing:"cubic-bezier(.42,0,.45,1)",fill:"both"});
                        } else {
                            const floor = y - (x-center)*.035;
                            dot.animate([
                                {transform:point(x,0),easing:"ease-in"},
                                {transform:point(x,floor),background:red,offset:.23,easing:"ease-out"},
                                {transform:point(x*.95,floor-4),background:red,offset:.32,easing:"ease-in"},
                                {transform:point(15,y+center*.035),background:red,offset:.82},
                                {transform:point(-3,y+32,.7),background:red,opacity:0}
                            ],{duration:520,delay:delay*310,fill:"both"});
                        }
                    }
                }
                if (success) {
                    const mark = part("left:50%;width:18px;height:18px;margin:-9px;display:grid;place-items:center;background:radial-gradient(circle at 35% 20%,#87f6b7,#2ad684 68%);box-shadow:0 0 0 4px #41df911a,0 0 16px #41df9166");
                    mark.innerHTML = '<svg width="13" height="13" viewBox="0 0 16 16"><path d="M3 8l3 3 7-7" fill="none" stroke="#083b25" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"/></svg>';
                    if (!reduced) mark.animate([{transform:"scale(0)"},{transform:"scale(1.16)",offset:.7},{transform:"scale(1)"}],{delay:280,duration:205,fill:"both"});
                }
            } catch { clean(); }
            return clean;
        }
        function markFieldSuccess(fieldEl) {
            if (!fieldEl) return;
            fieldEl.classList.add("success");
            setTimeout(() => fieldEl.classList.remove("success"), 1500);
        }
        function setBtnLoading(btn, loading) {
            if (!btn) return;
            if (loading) { btn.classList.add("loading"); btn.disabled = true; }
            else { btn.classList.remove("loading"); btn.disabled = false; }
        }
        function setBtnSuccess(btn) {
            if (!btn) return;
            btn.classList.add("success");
            const span = btn.querySelector("span");
            const icon = btn.querySelector("i");
            if (icon) icon.className = "fa-solid fa-check";
            if (span) span.textContent = "تم بنجاح";
        }
        function evaluatePasswordStrength(pwd) {
            const reqs = {
                length: pwd.length >= 6,
                upper: /[A-Z]/.test(pwd),
                lower: /[a-z]/.test(pwd),
                number: /[0-9]/.test(pwd)
            };
            let met = 0;
            Object.values(reqs).forEach(v => { if (v) met++; });
            let pct = 0, color = "linear-gradient(90deg, #E74C3C, #E67E22)";
            if (pwd.length === 0) { pct = 0; }
            else if (met === 1) { pct = 25; color = "linear-gradient(90deg, #E74C3C, #E74C3C)"; }
            else if (met === 2) { pct = 50; color = "linear-gradient(90deg, #E67E22, #F1C40F)"; }
            else if (met === 3) { pct = 75; color = "linear-gradient(90deg, #F1C40F, #3498DB)"; }
            else if (met === 4) { pct = 100; color = "linear-gradient(90deg, #3498DB, #2ECC71)"; }
            return { reqs, pct, color };
        }
        function updatePasswordStrengthUI(pwd) {
            const fill = document.getElementById("pwdStrengthFill");
            const wrap = document.getElementById("pwdStrength");
            const reqWrap = document.getElementById("pwdRequirements");
            if (!fill || !wrap || !reqWrap) return;
            const { reqs, pct, color } = evaluatePasswordStrength(pwd);
            fill.style.width = pct + "%";
            fill.style.background = color;
            reqWrap.querySelectorAll(".pwd-req").forEach(el => {
                const key = el.getAttribute("data-req");
                const met = reqs[key];
                el.classList.toggle("met", met);
                const i = el.querySelector("i");
                if (i) i.className = met ? "fa-solid fa-circle-check" : "fa-regular fa-circle";
            });
        }
        function showPasswordHelpers(show) {
            const wrap = document.getElementById("pwdStrength");
            const reqWrap = document.getElementById("pwdRequirements");
            if (wrap) wrap.classList.toggle("visible", show);
            if (reqWrap) reqWrap.classList.toggle("visible", show);
        }
        document.getElementById("signupForm").addEventListener("submit", async function(e) {
            e.preventDefault();
            const name = document.getElementById("signupName").value.trim();
            const email = document.getElementById("signupEmail").value.trim().toLowerCase();
            const phone = document.getElementById("signupPhone").value.trim();
            const password = document.getElementById("signupPassword").value;
            const alertBox = document.getElementById("signupAlert");
            const btn = document.getElementById("signupSubmitBtn");
            const showErr = (msg, ok = false) => {
                alertBox.innerText = msg;
                alertBox.className = "alert-msg" + (ok ? " success" : "");
                alertBox.style.display = "block";
            };
            const nameField = document.getElementById("signupName").closest(".auth-field");
            const emailField = document.getElementById("signupEmail").closest(".auth-field");
            const phoneField = document.getElementById("signupPhone").closest(".auth-field");
            const pwdField = document.getElementById("signupPassword").closest(".auth-field");

            if (name.split(/\s+/).filter(Boolean).length < 4) { shakeField(nameField); return showErr("الاسم يجب أن يكون رباعياً."); }
            if (!isValidEmail(email)) { shakeField(emailField); return showErr("أدخل بريدًا إلكترونيًا صحيحًا."); }
            if (!/^0?\d{10,11}$/.test(phone.replace(/\D/g, ""))) { shakeField(phoneField); return showErr("رقم الهاتف غير صحيح."); }
            if (password.length < 6) { shakeField(pwdField); return showErr("كلمة السر 6 أحرف على الأقل."); }
            showErr("جارٍ إنشاء الحساب...");
            alertBox.className = "alert-msg";
            setBtnLoading(btn, true);
            try {
                const { data: authData, error: authError } = await supabaseClient.auth.signUp({ email, password, options: { data: { nova_signup: true, full_name: name, phone } } });
                if (authError) {
                    setBtnLoading(btn, false);
                    shakeField(emailField);
                    if (authError.message?.toLowerCase().includes("already")) return showErr("هذا البريد مسجل بالفعل.");
                    return showErr("فشل إنشاء الحساب: " + authError.message);
                }
                if (!authData.user) { setBtnLoading(btn, false); return showErr("فشل إنشاء الحساب."); }
                setBtnLoading(btn, false);
                if (!authData.session) {
                    showErr("تم إنشاء الحساب. أكد بريدك الإلكتروني ثم سجل الدخول؛ وسيُفعّل الحساب حسب وضع التسجيل الحالي.", true);
                    return;
                }
                localStorage.setItem("nova_active_user", JSON.stringify({name, email, supabaseId: authData.user.id}));
                setBtnSuccess(btn);
                showErr("تم إنشاء الحساب. جارٍ تفعيل الحساب حسب وضع التسجيل الحالي...", true);
                setTimeout(() => { showMainApp(name); }, 900);
            } catch (err) {
                console.error(err);
                setBtnLoading(btn, false);
                showErr("حدث خطأ في الاتصال بـ Supabase.");
            }
        });

        function medixSetLoginJourney(state) {
            const form = document.getElementById("loginForm");
            const btn = document.getElementById("loginSubmitBtn");
            if (!form || !btn) return;
            if (!document.getElementById("medix-login-journey-style")) {
                const style = document.createElement("style");
                style.id = "medix-login-journey-style";
                style.textContent = `
                    .medix-login-journey{display:grid;grid-template-columns:1fr;gap:8px;margin:0 0 13px;padding:11px 13px 10px;border:1px solid rgba(212,175,55,.18);border-radius:13px;background:linear-gradient(110deg,rgba(212,175,55,.045),rgba(255,255,255,.018));opacity:0;transform:translateY(-5px);max-height:0;overflow:hidden;transition:opacity .28s ease,transform .35s cubic-bezier(.22,1,.36,1),max-height .35s ease,padding .35s ease,margin .35s ease}
                    .medix-login-journey.is-visible{opacity:1;transform:translateY(0);max-height:80px}
                    .medix-login-journey-line{position:relative;height:3px;border-radius:10px;background:rgba(212,175,55,.12);overflow:hidden}
                    .medix-login-journey-line:before{content:"";position:absolute;inset:0 auto 0 0;width:35%;border-radius:10px;background:linear-gradient(90deg,transparent,#d4af37,#f8e6a8);box-shadow:0 0 12px rgba(212,175,55,.65);animation:medixLoginTravel 1.45s cubic-bezier(.45,0,.55,1) infinite}
                    .medix-login-journey-copy{display:flex;align-items:center;justify-content:space-between;gap:10px;color:rgba(232,216,200,.78);font-size:11px;line-height:1.5}
                    .medix-login-journey-copy strong{color:#d9bd78;font-weight:700}
                    .medix-login-journey-dots{display:flex;align-items:center;gap:4px;direction:ltr}
                    .medix-login-journey-dots i{display:block;width:4px;height:4px;border-radius:50%;background:#d4af37;opacity:.28;animation:medixLoginDot .9s ease-in-out infinite}
                    .medix-login-journey-dots i:nth-child(2){animation-delay:.14s}.medix-login-journey-dots i:nth-child(3){animation-delay:.28s}
                    .medix-login-journey.is-success{border-color:rgba(46,204,113,.28);background:linear-gradient(110deg,rgba(46,204,113,.08),rgba(255,255,255,.018))}
                    .medix-login-journey.is-success .medix-login-journey-line:before{width:100%;animation:none;background:linear-gradient(90deg,#27ae60,#8be0ae);box-shadow:0 0 12px rgba(46,204,113,.45)}
                    .medix-login-journey.is-success .medix-login-journey-copy strong{color:#8be0ae}
                    .medix-login-journey.is-success .medix-login-journey-dots{width:17px;height:17px;justify-content:center;border-radius:50%;background:rgba(46,204,113,.14);color:#8be0ae;font-size:11px}
                    .medix-login-journey.is-success .medix-login-journey-dots i{display:none}
                    .medix-login-journey.is-success .medix-login-journey-dots:after{content:"✓";font-style:normal;font-weight:800}
                    @keyframes medixLoginTravel{0%{transform:translateX(-115%)}100%{transform:translateX(310%)}}
                    @keyframes medixLoginDot{0%,100%{opacity:.25;transform:scale(.8)}50%{opacity:1;transform:scale(1.25);box-shadow:0 0 7px rgba(212,175,55,.7)}}
                    @media(prefers-reduced-motion:reduce){.medix-login-journey,.medix-login-journey-line:before,.medix-login-journey-dots i{animation:none!important;transition:none!important}}
                `;
                document.head.appendChild(style);
            }
            let panel = document.getElementById("medixLoginJourney");
            if (!panel) {
                panel = document.createElement("div");
                panel.id = "medixLoginJourney";
                panel.className = "medix-login-journey";
                panel.setAttribute("role", "status");
                panel.setAttribute("aria-live", "polite");
                btn.parentNode.insertBefore(panel, btn);
            }
            if (state === "hide") {
                panel.classList.remove("is-visible", "is-success");
                return;
            }
            panel.classList.add("is-visible");
            panel.classList.toggle("is-success", state === "success");
            panel.innerHTML = state === "success"
                ? '<div class="medix-login-journey-copy"><strong>تم التحقق بنجاح</strong><span>جارٍ فتح مساحتك الدراسية</span><span class="medix-login-journey-dots"></span></div><div class="medix-login-journey-line"></div>'
                : '<div class="medix-login-journey-copy"><strong>جارٍ التحقق من بيانات الدخول</strong><span>اتصال آمن بـ MEDIX</span><span class="medix-login-journey-dots"><i></i><i></i><i></i></span></div><div class="medix-login-journey-line"></div>';
        }

        document.getElementById("loginForm").addEventListener("submit", async function(e) {
            e.preventDefault();
            const email = document.getElementById("loginEmail").value.trim().toLowerCase();
            const input = document.getElementById("loginPassword");
            const password = input.value;
            const alertBox = document.getElementById("loginAlert");
            const btn = document.getElementById("loginSubmitBtn");
            if (btn.disabled) return;
            const showErr = (msg, ok = false) => {
                alertBox.innerText = msg;
                alertBox.className = "alert-msg" + (ok ? " success" : "");
                alertBox.style.display = "block";
            };
            if (!email || !password) {
                if (!email) shakeField(document.getElementById("loginEmail").closest(".auth-field"));
                if (!password) shakeField(document.getElementById("loginPassword").closest(".auth-field"));
                return showErr("أدخل البريد الإلكتروني وكلمة السر.");
            }
            if (!isValidEmail(email)) return showErr("أدخل بريدًا إلكترونيًا صحيحًا.");
            alertBox.style.display = "none";
            alertBox.className = "alert-msg";
            medixSetLoginJourney("loading");
            setBtnLoading(btn, true);
            try {
                const { data: authData, error: authError } = await supabaseClient.auth.signInWithPassword({ email, password });
                if (authError || !authData || !authData.user) {
                    setBtnLoading(btn, false);
                    medixSetLoginJourney("hide");
                    const serviceRestricted = authError?.status === 402 || /exceed_egress_quota|service.*restricted|quota/i.test(String(authError?.message || ""));
                    if (serviceRestricted) {
                        return showErr("خدمة تسجيل الدخول متوقفة مؤقتًا بسبب تجاوز حصة المشروع. يلزم استعادة خدمة Supabase أو رفع الحصة من لوحة المشروع.");
                    }
                    if (authError?.code === "invalid_credentials" || authError?.message === "Invalid login credentials") {
                        if (input.value === password) animateLoginDots(input, false);
                        return showErr("البريد الإلكتروني أو كلمة السر غير صحيحة.");
                    }
                    return showErr("تعذّر التحقق من بيانات الدخول. حاول مرة أخرى بعد قليل.");
                }
                const { data: profile } = await supabaseClient.from("profiles").select("full_name,email").eq("id", authData.user.id).maybeSingle();
                const displayName = (profile && profile.full_name) ? profile.full_name : (authData.user.user_metadata?.full_name || email);
                localStorage.setItem("nova_active_user", JSON.stringify({name: displayName, email, supabaseId: authData.user.id}));
                btn.classList.remove("loading");
                medixSetLoginJourney("success");
                setBtnSuccess(btn);
                let finish;
                try {
                    if (input.value === password) finish = animateLoginDots(input, true);
                    if (!window.matchMedia("(prefers-reduced-motion: reduce)").matches)
                        await new Promise(resolve => setTimeout(resolve, 650));
                    await showMainApp(displayName);
                } finally {
                    if (finish) finish();
                    btn.disabled = false;
                    btn.classList.remove("success");
                    btn.querySelector("span").textContent = "تسجيل الدخول";
                    btn.querySelector("i").className = "fa-solid fa-right-to-bracket";
                    medixSetLoginJourney("hide");
                }
            } catch (err) {
                console.error(err);
                setBtnLoading(btn, false);
                medixSetLoginJourney("hide");
                const serviceRestricted = err?.status === 402 || /exceed_egress_quota|service.*restricted|quota/i.test(String(err?.message || ""));
                showErr(serviceRestricted
                    ? "خدمة تسجيل الدخول متوقفة مؤقتًا بسبب تجاوز حصة المشروع. يلزم استعادة خدمة Supabase أو رفع الحصة من لوحة المشروع."
                    : "خطأ في الاتصال بـ Supabase.");
            }
        });

        let forgotStudentId = "";
        function openForgot() {
            document.getElementById("forgotModal").style.display = "flex";
            document.getElementById("forgotStep1").style.display = "block";
            document.getElementById("forgotStep2").style.display = "none";
            document.getElementById("forgotAlert").style.display = "none";
            document.getElementById("newPassword").value = "";
            forgotStudentId = "";
        }
        function closeForgot() { document.getElementById("forgotModal").style.display = "none"; }
        function forgotShow(msg, ok = false) {
            const a = document.getElementById("forgotAlert");
            a.innerText = msg; a.className = "alert-msg" + (ok ? " success" : ""); a.style.display = "block";
        }
        async function verifyForgotIdentity() {
            const email = document.getElementById("forgotEmail").value.trim();
            if (!email) return forgotShow("اكتب البريد الإلكتروني.");
            forgotShow("جارٍ إرسال رابط استعادة كلمة السر...");
            try {
                const { error } = await supabaseClient.auth.resetPasswordForEmail(email, {
                    redirectTo: window.location.origin + window.location.pathname
                });
                if (error) { return forgotShow("فشل إرسال رابط الاستعادة: " + error.message); }
                forgotShow("تم إرسال رابط استعادة كلمة السر إلى بريدك الإلكتروني.", true);
            } catch (err) {
                console.error(err);
                forgotShow("خطأ في الاتصال بـ Supabase.");
            }
        }
        async function resetPassword() {
            const newPass = document.getElementById("newPassword").value;
            if (!forgotStudentId) return forgotShow("أعد التحقق.");
            if (newPass.length < 6) return forgotShow("كلمة السر 6 أحرف على الأقل.");
            forgotShow("جارٍ تحديث كلمة السر...");
            try {
                const { error } = await supabaseClient.auth.updateUser({ password: newPass });
                if (error) return forgotShow("فشل تحديث كلمة السر: " + error.message);
                forgotShow("تم تحديث كلمة السر بنجاح.", true);
                setTimeout(() => { closeForgot(); switchAuthMode("login"); }, 1500);
            } catch (err) {
                console.error(err);
                forgotShow("خطأ في الاتصال بـ Supabase.");
            }
        }

        function renderMedixSmartDashboard(){
 const recentHost=document.getElementById('medixDashboardRecent'),subjectHost=document.getElementById('medixDashboardSubjects');
 if(recentHost){
  let recent=[];try{recent=medixFeatureRead('recent',[])}catch(_){}
  recent=(Array.isArray(recent)?recent:[]).filter(f=>f&&f.url&&mxBlockCanOpen(f.block)&&mxResourceCanOpen(f.url));
  const seen=new Set();recent=recent.filter(f=>{const k=medixResourceKey(f.url);if(seen.has(k))return false;seen.add(k);return true}).slice(0,3);
  recentHost.replaceChildren();
  if(!recent.length){const e=document.createElement('p');e.className='medix-smart-empty';e.textContent='لسه مفيش ملفات اتفتحت مؤخرًا. افتح أول محاضرة وهتظهر هنا.';recentHost.append(e);}
  recent.forEach(file=>{const b=document.createElement('button');b.type='button';b.className='medix-recent-learning';const icon=document.createElement('span');icon.className='medix-recent-icon';const glyph=document.createElement('i');glyph.className='fa-solid '+(isAudioUrl(file.url)||file.fileType==='audio'?'fa-headphones':file.fileType==='record'?'fa-microphone-lines':'fa-file-pdf');icon.append(glyph);const copy=document.createElement('span');copy.className='medix-recent-copy';const title=document.createElement('strong');title.textContent=file.name||'ملف دراسي';const meta=document.createElement('small');meta.textContent=[mxResumeLabel(file),file.subject,file.block,file.type||file.subType].filter(Boolean).join(' · ');copy.append(title,meta);const arrow=document.createElement('i');arrow.className='fa-solid fa-arrow-up-left';b.append(icon,copy,arrow);b.onclick=()=>openMedixFeatureFile(file);recentHost.append(b);});
 }
 if(subjectHost){
  subjectHost.replaceChildren();const subjects=(Array.isArray(coreSubjects)?coreSubjects:[]).map(s=>({subject:s,progress:computeSubjectProgress(s.name)})).filter(x=>x.progress>0).sort((a,b)=>b.progress-a.progress).slice(0,3);
  if(!subjects.length){const e=document.createElement('p');e.className='medix-smart-empty';e.textContent='ابدأ بمذاكرة ملفات المواد لتظهر نسبة تقدمك هنا.';subjectHost.append(e);}
  subjects.forEach(x=>{const b=document.createElement('button');b.type='button';b.className='medix-subject-progress-row';b.onclick=()=>openSubject(x.subject.name);const top=document.createElement('span');top.className='medix-subject-progress-top';const name=document.createElement('strong');name.textContent=x.subject.name;const pct=document.createElement('b');pct.textContent=x.progress+'%';top.append(name,pct);const track=document.createElement('span');track.className='medix-subject-progress-track';const fill=document.createElement('i');fill.style.width=x.progress+'%';track.append(fill);b.append(top,track);subjectHost.append(b);});
 }
}

function renderHomeOverview() {
            window.mxStudyPlan?.();
            renderDashboardLastOpened();
            renderMedixSmartDashboard();
            updateDashboardStats();
            updateDashExamCard();
            const streak = document.getElementById('n2DashStreak');
            const focus = document.getElementById('n2DashFocus');
            if (streak) streak.textContent = n2Streak();
            if (focus) focus.textContent = loadTimerStats().minutes;
            renderDashTasks();
            if (typeof renderMedixWeeklyReport === 'function') renderMedixWeeklyReport();
        }
        function medixStudentFirstName(fullName) {
            const name=String(fullName||'').trim();
            if(!name||name.includes('@'))return 'Student';
            return name.split(/\s+/)[0];
        }
        function novaEnterApprovedApp(userName) {
            loadPdfCompleted();
            loadFocusSettings();
            if (typeof startMedixFeatures === 'function') startMedixFeatures();
            document.getElementById("userInfoDisplay").textContent = naAdmin ? "MINO" : (naEditorProfile?.display_name||medixStudentFirstName(userName));document.getElementById("novaEditorButton").hidden=!naEditorProfile;
            const overlay = document.getElementById("authOverlay");
            overlay.classList.add("hiding");
            setTimeout(() => {
                overlay.style.display = "none";
                overlay.classList.remove("hiding");
            }, 520);
            medixRestoreLastView();
            startAppointmentsCountdown();
        }
        async function logout() {
            try {
                const { error } = await supabaseClient.auth.signOut({ scope: 'local' });
                if (error) throw error;
            } catch (error) {
                console.error(error);
                alert("تعذر تسجيل الخروج. حاول مرة أخرى.");
                return;
            }
            novaAccessReset();
            localStorage.removeItem('medix_offline_last_user');
            if (typeof stopMedixFeatures === 'function') stopMedixFeatures();
            localStorage.removeItem("nova_active_user");
            const overlay = document.getElementById("authOverlay");
            overlay.style.display = "flex";
            overlay.classList.remove("hiding");
            document.getElementById("userInfoDisplay").innerText = "أهلاً بك";
            switchAuthMode("login");
            document.getElementById("loginEmail").value = "";
            document.getElementById("loginPassword").value = "";
            document.getElementById("loginAlert").style.display = "none";
            document.getElementById("signupAlert").style.display = "none";
            showSection("home", document.querySelector('.tab-btn[onclick*="home"]'));
            setTimeout(() => playEntrance(), 60);
        }
        function toggleTheme() {
            const html = document.documentElement;
            const current = html.getAttribute("data-theme");
            if (current === "light") html.removeAttribute("data-theme");
            else html.setAttribute("data-theme", "light");
        }
        document.addEventListener("click", function(e) {
            if (e.target.classList.contains("modal")) {
                const id = e.target.id;
                if (id === "audioPlayerModal") minimizeAudioPlayer();
                else if (id === "pdfViewerModal") closePDFViewer();
                else e.target.style.display = "none";
            }
        });
        document.addEventListener("keydown", function(e) {
            if (e.key !== "Escape") return;
            const audio = document.getElementById("audioPlayerModal");
            const pdf = document.getElementById("pdfViewerModal");
            if (audio && audio.style.display === "flex") { minimizeAudioPlayer(); return; }
            if (pdf && pdf.style.display === "flex") { closePDFViewer(); return; }
        });

        document.addEventListener('click', function(e) {
            if (e.defaultPrevented) return;
            if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
            const a = e.target.closest('a');
            if (!a) return;
            if (a.hasAttribute('download')) return;
            let href = a.getAttribute('href') || '';
            if (!href || href === '#' || /^(javascript:|mailto:|tel:)/i.test(href)) return;
            if (/^(https?:)?\/\//i.test(href)) return;
            const clean = href.split('#')[0].split('?')[0];
            const name = a.dataset.novaName || decodeURIComponent(clean.split('/').pop());
            const ctx = {
                subject: a.dataset.novaSubject || '',
                block:   a.dataset.novaBlock   || '',
                type:    a.dataset.novaType    || '',
                subType: a.dataset.novaSub     || ''
            };
            if (isAudioUrl(clean)) {
                e.preventDefault();
                openAudioPlayer(href, name, ctx.subject, ctx.block, ctx.type, ctx.subType);
            } else if (/\.pdf$/i.test(clean)) {
                e.preventDefault();
                openPDFViewer(href, name, ctx.subject, ctx.block, ctx.type, ctx.subType);
            }
        });

        document.querySelectorAll('.auth-submit').forEach(btn => {
            btn.addEventListener('click', function(e) {
                const r = document.createElement('span');
                r.className = 'ripple';
                const rect = this.getBoundingClientRect();
                const size = Math.max(rect.width, rect.height);
                r.style.width = r.style.height = size + 'px';
                r.style.left = (e.clientX - rect.left - size / 2) + 'px';
                r.style.top = (e.clientY - rect.top - size / 2) + 'px';
                this.appendChild(r);
                setTimeout(() => r.remove(), 700);
            });
        });

        (function initPasswordStrength() {
            const pwdInput = document.getElementById("signupPassword");
            if (!pwdInput) return;
            pwdInput.addEventListener("focus", () => showPasswordHelpers(true));
            pwdInput.addEventListener("input", () => updatePasswordStrengthUI(pwdInput.value));
            pwdInput.addEventListener("blur", () => { if (!pwdInput.value) showPasswordHelpers(false); });
        })();

        (function initParallax(){
            const layer=document.getElementById('authParallaxLayer');
            if(!layer||!matchMedia('(hover:hover) and (pointer:fine)').matches||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
            let x=0,y=0,tx=0,ty=0,frame=0;
            function tick(){
                frame=0;if(document.hidden||!document.body.classList.contains('nova-locked'))return;
                x+=(tx-x)*.15;y+=(ty-y)*.15;layer.style.transform='translate3d('+x+'px,'+y+'px,0)';
                if(Math.abs(tx-x)+Math.abs(ty-y)>.1)frame=requestAnimationFrame(tick);
            }
            window.addEventListener('pointermove',e=>{
                if(!document.body.classList.contains('nova-locked'))return;
                tx=(e.clientX/innerWidth-.5)*44;ty=(e.clientY/innerHeight-.5)*44;
                if(!frame)frame=requestAnimationFrame(tick);
            },{passive:true});
        })();
        /* MX_PARTICLES */
        (function initParticles(){
            const canvas=document.getElementById('authParticles');
            if(!canvas||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
            const ctx=canvas.getContext('2d');if(!ctx)return;
            let particles=[],w=0,h=0,frame=0,last=0;
            function resize(){
                w=canvas.width=canvas.offsetWidth;h=canvas.height=canvas.offsetHeight;
                particles=Array.from({length:Math.min(innerWidth<768?10:24,Math.floor(w*h/35000))},()=>({
                    x:Math.random()*w,y:Math.random()*h,vx:(Math.random()-.5)*.25,vy:(Math.random()-.5)*.25,r:Math.random()*1.5+.5
                }));
            }
            function draw(t){
                frame=0;if(document.hidden||!document.body.classList.contains('nova-locked'))return;
                if(t-last>=40){
                    last=t;ctx.clearRect(0,0,w,h);ctx.fillStyle='#d4af3780';
                    for(const p of particles){
                        p.x+=p.vx;p.y+=p.vy;if(p.x<0||p.x>w)p.vx*=-1;if(p.y<0||p.y>h)p.vy*=-1;
                        ctx.beginPath();ctx.arc(p.x,p.y,p.r,0,Math.PI*2);ctx.fill();
                    }
                }
                frame=requestAnimationFrame(draw);
            }
            function sync(){
                if(!document.hidden&&document.body.classList.contains('nova-locked')){
                    if(!frame){resize();frame=requestAnimationFrame(draw);}
                }else if(frame){cancelAnimationFrame(frame);frame=0;}
            }
            window.addEventListener('resize',resize,{passive:true});
            document.addEventListener('visibilitychange',sync);
            new MutationObserver(sync).observe(document.body,{attributes:true,attributeFilter:['class']});sync();
        })();
        /* MX_END_PARTICLES */

        function playHomeEntrance() {
            const home = document.getElementById('homeSection');
            if (!home) return;
            const animated = home.querySelectorAll('.carousel-container, .home-credit, .contact-btn-wrapper, .contact-btn');
            animated.forEach(el => { el.style.animation = 'none'; void el.offsetHeight; el.style.animation = ''; });
        }
        (function patchShowSectionForHome() {
            const originalShow = window.showSection;
            window.showSection = function(section, btnElement) {
                if (typeof originalShow === 'function') { originalShow(section, btnElement); }
                if (section === 'home') { setTimeout(playHomeEntrance, 120); }
            };
        })();
        window.addEventListener('load', () => {
            setTimeout(() => {
                if (document.getElementById('homeSection')?.classList.contains('active')) {
                    playHomeEntrance();
                }
            }, 350);
        });

        window.novaToast = function(message, type = 'info', duration = 3200) {
            const host = document.getElementById('novaToastHost');
            if (!host) return;

            const icons = {
                success: 'fa-circle-check',
                error:   'fa-circle-exclamation',
                info:    'fa-circle-info',
                warn:    'fa-triangle-exclamation'
            };
            const t = document.createElement('div');
            t.className = `nova-toast ${type}`;
            t.innerHTML = `
                <div class="nt-icon"><i class="fa-solid ${icons[type] || icons.info}"></i></div>
                <div class="nt-msg">${String(message).replace(/[<>]/g, c => ({'<':'&lt;','>':'&gt;'}[c]))}</div>`;
            host.appendChild(t);

            const kill = () => {
                t.classList.add('leaving');
                setTimeout(() => t.remove(), 420);
            };
            setTimeout(kill, duration);
            t.addEventListener('click', kill);
        };

        (function patchAlerts() {
            const nativeAlert = window.alert;
            window.alert = function(msg) {
                try {
                    const isError = /خطأ|error|fail|فشل|غير|راسب/i.test(String(msg));
                    window.novaToast(msg, isError ? 'error' : 'info', 3000);
                } catch (e) { nativeAlert.call(window, msg); }
            };
        })();

        (function initScrollBar() {
            const bar = document.getElementById('novaScrollBar');
            if (!bar) return;
            let ticking = false;
            function update() {
                const h = document.documentElement;
                const scrolled = h.scrollTop;
                const total = h.scrollHeight - h.clientHeight;
                const pct = total > 0 ? scrolled / total : 0;
                bar.style.transform = `scaleX(${pct})`;
                ticking = false;
            }
            window.addEventListener('scroll', () => {
                if (!ticking) { ticking = true; requestAnimationFrame(update); }
            }, { passive: true });
            update();
        })();

        (function initBackTop() {
            const btn = document.getElementById('novaBackTop');
            if (!btn) return;
            window.addEventListener('scroll', () => {
                btn.classList.toggle('show', window.scrollY > 400);
            }, { passive: true });
            btn.addEventListener('click', () => {
                window.scrollTo({ top: 0, behavior: 'smooth' });
            });
        })();

        (function initCursorGlow(){
            const glow=document.getElementById('novaCursorGlow');
            if(!glow||!matchMedia('(hover:hover) and (pointer:fine)').matches||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
            let x=innerWidth/2,y=innerHeight/2,tx=x,ty=y,frame=0;
            function tick(){
                frame=0;if(document.hidden)return;
                x+=(tx-x)*.2;y+=(ty-y)*.2;glow.style.transform='translate('+x+'px,'+y+'px) translate(-50%,-50%)';
                if(Math.abs(tx-x)+Math.abs(ty-y)>.2)frame=requestAnimationFrame(tick);
            }
            window.addEventListener('pointermove',e=>{tx=e.clientX;ty=e.clientY;if(!frame)frame=requestAnimationFrame(tick);},{passive:true});
        })();

        (function initDust() {
            const host = document.getElementById('novaAmbient');
            if (!host) return;
            if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
            const count = window.innerWidth < 768 ? 8 : 16;
            for (let i = 0; i < count; i++) {
                const d = document.createElement('div');
                d.className = 'nova-dust';
                d.style.left = Math.random() * 100 + '%';
                d.style.top = (60 + Math.random() * 40) + '%';
                d.style.animationDuration = (12 + Math.random() * 12) + 's';
                d.style.animationDelay = (-Math.random() * 16) + 's';
                d.style.opacity = '0';
                host.appendChild(d);
            }
        })();


        (function initReveal(){
            if(!('IntersectionObserver' in window)||matchMedia('(prefers-reduced-motion:reduce)').matches)return;
            const selector='.dash-stat-card,.dash-section-title,.tasks-card,.subject-card,.block-dash-card,.countdown-section,.study-timer-section,.saved-item';
            const io=new IntersectionObserver(entries=>{
                for(const en of entries)if(en.isIntersecting){en.target.classList.add('revealed');io.unobserve(en.target);}
            },{threshold:.12,rootMargin:'0px 0px -40px 0px'});
            function attach(root){
                if(root.nodeType!==1)return;
                const watch=el=>{if(!el.classList.contains('reveal-on-scroll')){el.classList.add('reveal-on-scroll');io.observe(el);}};
                if(root.matches(selector))watch(root);
                root.querySelectorAll(selector).forEach(watch);
            }
            const observer=new MutationObserver(records=>{
                for(const record of records)for(const node of record.addedNodes)attach(node);
            });
            document.querySelectorAll('.section-content').forEach(sec=>{attach(sec);observer.observe(sec,{childList:true,subtree:true});});
        })();

        (function patchShowMainApp() {
            const original = window.showMainApp;
            if (typeof original === 'function') {
                window.showMainApp = async function(userName) {
                    await original(userName);
                    const visibleName = naAdmin ? 'MINO' : (naEditorProfile?.display_name || document.getElementById('userInfoDisplay').textContent || userName);
                    setTimeout(() => {
                        window.novaToast(`أهلاً بك يا ${visibleName} — نورت MEDIX`, 'success', 3600);
                    }, 700);
                };
            }
        })();

        (function patchToggleSave() {
            const original = window.toggleSave;
            if (typeof original === 'function') {
                window.toggleSave = function(url, name, subject, block, type, subType, event) {
                    const wasSaved = isSaved(url);
                    original(url, name, subject, block, type, subType, event);
                    window.novaToast(
                        wasSaved ? 'تمت الإزالة من المحفوظات' : 'تم حفظ الملف في المحفوظات',
                        wasSaved ? 'info' : 'success',
                        2200
                    );
                };
            }
        })();

        (function unlockAudioOnGesture() {
            const tryUnlock = () => {
                const ctx = getAlarmCtx();
                if (ctx && ctx.state === 'running') {
                    document.removeEventListener('click', tryUnlock, true);
                    document.removeEventListener('touchstart', tryUnlock, true);
                    document.removeEventListener('keydown', tryUnlock, true);
                }
            };
            document.addEventListener('click', tryUnlock, true);
            document.addEventListener('touchstart', tryUnlock, true);
            document.addEventListener('keydown', tryUnlock, true);
        })();


function n2Get(k, fallback){try{return JSON.parse(localStorage.getItem('nova2:'+getUserKey()+':'+k))??fallback}catch(e){return fallback}}
function n2Set(k,v){localStorage.setItem('nova2:'+getUserKey()+':'+k,JSON.stringify(v));if(k==='notes'&&typeof medixLocalToolsChanged==='function')medixLocalToolsChanged()}
function n2Day(d=new Date()){return d.getFullYear()+'-'+String(d.getMonth()+1).padStart(2,'0')+'-'+String(d.getDate()).padStart(2,'0')}
function n2MarkDay(){const days=n2Get('days',[]),day=n2Day();if(!days.includes(day)){days.push(day);n2Set('days',days)}}
function n2Streak(){const days=new Set(n2Get('days',[]));let d=new Date(),n=0;if(!days.has(n2Day(d)))d.setDate(d.getDate()-1);while(days.has(n2Day(d))){n++;d.setDate(d.getDate()-1)}return n}
function n2Files(){const out=[];for(const [subject,blocks] of Object.entries(subjectFiles))for(const [block,groups] of Object.entries(blocks)){if(!/^B[2-5]$/.test(block)||!mxBlockCanOpen(block))continue;for(const [type,items] of Object.entries(groups)){if(type==='Data'){for(const [subType,arr] of Object.entries(items||{}))if(Array.isArray(arr))for(const f of arr)out.push({...f,subject,block,type,subType})}else if(Array.isArray(items))for(const f of items)out.push({...f,subject,block,type,subType:''})}}return out.filter(f=>f.url&&f.name)}
function n2Open(f){n2CloseSearch();if(!mxBlockCanOpen(f.block))return;if(f.subType==='Records'||f.fileType==='record')openNOVARecord(f.url,f.name,f.subject,f.block,f.type,f.subType);else if(isAudioUrl(f.url))openAudioPlayer(f.url,f.name,f.subject,f.block,f.type,f.subType);else openPDFViewer(f.url,f.name,f.subject,f.block,f.type,f.subType)}
function n2Home(){renderHomeOverview();const name=naAdmin?'MINO':(naEditorProfile?.display_name||document.getElementById('userInfoDisplay').textContent||'Student').trim();document.getElementById('n2Welcome').textContent='Welcome, '+name+'.';}
function n2Search(q=''){if(document.getElementById('authOverlay').style.display!=='none')return;const d=document.getElementById('n2SearchDialog');d.classList.add('open');const i=document.getElementById('n2SearchInput');i.value=q;n2Results(q);i.focus()}
function n2CloseSearch(){document.getElementById('n2SearchDialog').classList.remove('open')}
function n2Results(q){
 const wrap=document.getElementById('n2SearchResults'),query=q.trim(),needle=query.toLowerCase();
 wrap.replaceChildren();
 const highlight=(element,value)=>{
  const text=String(value),i=text.toLowerCase().indexOf(needle);
  if(!needle||i<0){element.textContent=text;return;}
  const mark=document.createElement('mark');mark.textContent=text.slice(i,i+query.length);
  element.append(text.slice(0,i),mark,text.slice(i+query.length));
 };
 const group=title=>{
  const section=document.createElement('section'),heading=document.createElement('h3');
  section.className='medix-search-group';heading.textContent=title;section.append(heading);wrap.append(section);return section;
 };
 const result=(parent,title,meta,icon,action)=>{
  const button=document.createElement('button'),glyph=document.createElement('i'),copy=document.createElement('span'),name=document.createElement('strong');
  button.type='button';button.className='n2-search-result';glyph.className='fa-solid '+icon;glyph.setAttribute('aria-hidden','true');
  highlight(name,title);copy.append(name);
  if(meta){const sub=document.createElement('small');sub.textContent=meta;copy.append(sub);}
  button.append(glyph,copy);button.onclick=action;parent.append(button);
 };
 if(!needle){
  const section=group('اختصارات');
  for(const [name,sectionName,icon] of [['الرئيسية','home','fa-house'],['المواد الأساسية','core','fa-book-open'],['المحفوظات','saved','fa-star']])
   result(section,name,'',icon,()=>{n2CloseSearch();showSection(sectionName);});
  return;
 }
 const subjects=coreSubjects.filter(s=>s.name.toLowerCase().includes(needle)).slice(0,20);
 const files=n2Files().filter(f=>[f.name,f.subject,f.block,f.type,bSubtitles[Number(f.block.slice(1))]].join(' ').toLowerCase().includes(needle)).slice(0,60);
 if(subjects.length){const section=group('المواد');for(const s of subjects)result(section,s.name,'مادة أساسية','fa-book-open',()=>{n2CloseSearch();openSubject(s.name);document.querySelector('.tab-btn[onclick*="core"]')?.classList.add('active');});}
 if(files.length){const section=group('الملفات');for(const f of files)result(section,f.name,[f.subject,f.block,f.subType||f.type].join(' · '),'fa-file-lines',()=>n2Open(f));}
 if(!subjects.length&&!files.length){const empty=document.createElement('p');empty.className='medix-search-empty';empty.textContent='لا توجد نتائج مطابقة. جرّب اسم مادة أو رقم بلوك أو كلمة من عنوان الملف.';wrap.append(empty);}
}
function n2NoteToggle(){const p=document.getElementById('n2NotePanel');p.classList.toggle('open');if(pdfCurrentFile){const notes=n2Get('notes',{});document.getElementById('n2LectureNote').value=(notes[medixResourceKey(pdfCurrentFile.url)]||notes[pdfCurrentFile.url]||medixFindLegacyNote(notes,pdfCurrentFile))?.text||''}}
function n2SaveNote(){if(!pdfCurrentFile)return;const notes=n2Get('notes',{}),url=pdfCurrentFile.url,key=medixResourceKey(url),old=medixFindLegacyNote(notes,pdfCurrentFile);if(old)Object.keys(notes).forEach(k=>{if(k!==key&&notes[k]===old)delete notes[k];});notes[key]={...pdfCurrentFile,storagePath:medixDownloadSources.get(url)||'',text:document.getElementById('n2LectureNote').value};if(key!==url)delete notes[url];n2Set('notes',notes);n2MarkDay();if(window.novaToast)window.novaToast('تم حفظ الملاحظات','success',1800)}
const n2OriginalLast=setLastOpened;setLastOpened=function(f){n2MarkDay();n2OriginalLast(f);const p=document.getElementById('n2NotePanel');if(p){p.classList.remove('open');document.getElementById('n2LectureNote').value=''}n2Home()};
const n2OriginalStatus=toggleFileStatus;toggleFileStatus=function(...a){n2OriginalStatus(...a);n2MarkDay();n2Home()};
document.addEventListener('keydown',e=>{if((e.ctrlKey||e.metaKey)&&e.key.toLowerCase()==='k'){e.preventDefault();n2Search()}if(e.key==='Escape')n2CloseSearch()});

        document.addEventListener("DOMContentLoaded", async function() {
            const overlay = document.getElementById("authOverlay");
            let restored = false;
            try {
                const { data, error } = await supabaseClient.auth.getSession();
                if (error) throw error;
                const user = data.session?.user;
                if (user) {
                    let cached = null;
                    try { cached = JSON.parse(localStorage.getItem("nova_active_user")); } catch (_) {}
                    if (cached?.supabaseId !== user.id) cached = null;
                    const name = cached?.name || user.user_metadata?.full_name || user.email || "Student";
                    localStorage.setItem("nova_active_user", JSON.stringify({
                        name, email: user.email, supabaseId: user.id
                    }));
                    restored = true;
                    await showMainApp(name);
                } else {
                    localStorage.removeItem("nova_active_user");
                }
            } catch (error) {
                console.error("Session restoration failed", error);
                const msg = document.getElementById("loginAlert");
                msg.textContent = "تعذر استرجاع الجلسة. تحقق من الاتصال ثم أعد المحاولة.";
                msg.style.display = "block";
            } finally {
                overlay.removeAttribute("aria-busy");
                if (!restored) playEntrance();
            }
            loadPdfCompleted();
            initCarousel();
        }, { once: true });

        console.log("MEDIX Portal loaded.");
    
/* MEDIX_MINI_PLAYER_MOVE_RESIZE_V2 */
(function initMedixMiniPlayerControls(){
 const init=()=>{
  const mini=document.getElementById('audioMiniPlayer');
  if(!mini||mini.dataset.mxMoveResizeReady==='v2')return;
  mini.dataset.mxMoveResizeReady='v2';
  const userKey=()=>typeof getUserKey==='function'?getUserKey():'guest';
  const storageKey=()=> 'medix_audio_mini_geometry_v2:'+userKey();
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,v));
  let saved=null;
  try{saved=JSON.parse(localStorage.getItem(storageKey())||'null')}catch(_){}
  const setGeometry=g=>{
   const maxW=Math.max(280,innerWidth-12),maxH=Math.max(76,innerHeight-12);
   const width=clamp(Number(g.width)||mini.getBoundingClientRect().width,280,maxW);
   const height=clamp(Number(g.height)||mini.getBoundingClientRect().height,76,maxH);
   const left=clamp(Number(g.left)||0,6,Math.max(6,innerWidth-width-6));
   const top=clamp(Number(g.top)||0,6,Math.max(6,innerHeight-height-6));
   mini.classList.add('mx-mini-custom-position');
   Object.assign(mini.style,{left:left+'px',top:top+'px',bottom:'auto',right:'auto',width:width+'px',height:height+'px',transform:'none'});
  };
  const save=()=>{
   const r=mini.getBoundingClientRect();
   try{localStorage.setItem(storageKey(),JSON.stringify({left:r.left,top:r.top,width:r.width,height:r.height}))}catch(_){}
  };
  if(saved&&Number.isFinite(saved.left)&&Number.isFinite(saved.top))setGeometry(saved);

  let grip=mini.querySelector('.mx-mini-resize-grip');
  if(!grip){
   grip=document.createElement('button');
   grip.type='button';grip.className='mx-mini-resize-grip';
   grip.setAttribute('aria-label','اسحب لتكبير أو تصغير المشغل');
   grip.title='اسحب لتغيير حجم المشغل';
   grip.innerHTML='<span aria-hidden="true"></span>';
   mini.appendChild(grip);
  }
  let action=null,suppressClick=false,suppressTimer=0;
  const finish=()=>{
   if(!action)return;
   if(action.moved){save();suppressClick=true;clearTimeout(suppressTimer);suppressTimer=setTimeout(()=>suppressClick=false,400);}
   mini.classList.remove('mx-mini-dragging','mx-mini-resizing');
   action=null;
  };
  mini.addEventListener('pointerdown',e=>{
   if(e.button!==0||(e.target.closest('button,a,input,select,textarea')&&!e.target.closest('.mx-mini-resize-grip')))return;
   const r=mini.getBoundingClientRect();
   const isResize=e.target.closest('.mx-mini-resize-grip');
   action={type:isResize?'resize':'drag',id:e.pointerId,x:e.clientX,y:e.clientY,left:r.left,top:r.top,width:r.width,height:r.height,moved:false};
   // Keep native click targeting intact so tapping the player opens the full recording.
   if(action.type==='drag')mini.classList.add('mx-mini-dragging');
  });
  window.addEventListener('pointermove',e=>{
   if(!action||action.id!==e.pointerId)return;
   const dx=e.clientX-action.x,dy=e.clientY-action.y;
   if(!action.moved&&Math.hypot(dx,dy)<4)return;
   action.moved=true;
   if(action.type==='drag'){
    setGeometry({left:action.left+dx,top:action.top+dy,width:action.width,height:action.height});
   }else{
    mini.classList.add('mx-mini-resizing');
    setGeometry({left:action.left,top:action.top,width:action.width+dx,height:action.height+dy});
   }
  });
  window.addEventListener('pointerup',e=>{if(action?.id===e.pointerId)finish()});
  window.addEventListener('pointercancel',e=>{if(action?.id===e.pointerId)finish()});
  mini.addEventListener('click',e=>{
   if(suppressClick){e.preventDefault();e.stopImmediatePropagation();suppressClick=false;clearTimeout(suppressTimer);}
  },true);
  window.addEventListener('resize',()=>{
   if(!mini.classList.contains('mx-mini-custom-position'))return;
   const r=mini.getBoundingClientRect();
   setGeometry({left:Math.min(r.left,innerWidth-r.width-6),top:Math.min(r.top,innerHeight-r.height-6),width:Math.min(r.width,innerWidth-12),height:Math.min(r.height,innerHeight-12)});
   save();
  },{passive:true});
 };
 if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',init,{once:true});else init();
})();;
