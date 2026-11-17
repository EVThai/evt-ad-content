-- หมวดหมู่โฆษณาเริ่มต้น (รันซ้ำได้)
insert into categories (code, name_th, name_en) values
  ('general',     'ทั่วไป',                 'General'),
  ('food',        'อาหารและเครื่องดื่ม',     'Food & beverage'),
  ('alcohol',     'เครื่องดื่มแอลกอฮอล์',    'Alcohol'),
  ('gambling',    'การพนัน/เสี่ยงโชค',       'Gambling'),
  ('political',   'การเมือง',               'Political'),
  ('finance',     'การเงิน/สินเชื่อ',        'Finance'),
  ('education',   'การศึกษา',               'Education'),
  ('health',      'สุขภาพ/ยา',              'Health'),
  ('real_estate', 'อสังหาริมทรัพย์',         'Real estate'),
  ('public',      'ประกาศสาธารณะ',          'Public service')
on conflict (code) do nothing;
