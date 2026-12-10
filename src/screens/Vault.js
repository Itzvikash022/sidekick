import React, { useEffect, useMemo, useState } from 'react';
import { View, Pressable, ScrollView, Alert, Switch } from 'react-native';
import * as Clipboard from 'expo-clipboard';
import * as VaultDB from '../vault';
import { useApp } from '../ctx';
import { C, G, R } from '../theme';
import { T, Icon, IconBtn, Card, Btn, Page, SectionTitle, Field, Sheet, Chip, Badge, Empty } from '../ui';
import { iso, short, validDate } from '../lib';

const SORTS = [['newest', 'Newest'], ['name', 'Name'], ['expiry', 'Expiry']];

function FolderSheet({ visible, folder, onClose, onSaved }) {
  const [name, setName] = useState('');
  const [color, setColor] = useState(VaultDB.FOLDER_COLORS[0]);
  useEffect(() => {
    if (!visible) return;
    setName(folder?.name || '');
    setColor(folder?.color || VaultDB.FOLDER_COLORS[0]);
  }, [visible, folder]);
  const save = () => {
    if (!name.trim()) return;
    VaultDB.saveFolder({ id: folder?.id, name: name.trim(), color });
    onSaved();
    onClose();
  };
  return (
    <Sheet visible={visible} title={folder?.id ? 'Edit folder' : 'New folder'} onClose={onClose} footer={[
      folder?.id ? <Btn key="d" kind="danger" label="Delete" onPress={() => { VaultDB.delFolder(folder.id); onSaved(); onClose(); }} /> : null,
      <Btn key="s" label="Save" style={{ flex: 1 }} onPress={save} />,
    ]}>
      <Field label="Folder name" value={name} onChangeText={setName} placeholder="e.g. Tax, Vehicle, Insurance" />
      <T v="label-md" c={C.textVar}>Color</T>
      <View style={{ flexDirection: 'row', gap: G.sm, flexWrap: 'wrap' }}>
        {VaultDB.FOLDER_COLORS.map((col) => (
          <Pressable
            key={col}
            onPress={() => setColor(col)}
            style={{ width: 32, height: 32, borderRadius: 16, backgroundColor: col, borderWidth: color === col ? 3 : 0, borderColor: C.text }}
          />
        ))}
      </View>
    </Sheet>
  );
}

function DocDetailSheet({ doc, folders, onClose, onSaved }) {
  const [f, setF] = useState({});
  const [fields, setFields] = useState([]);
  const [revealed, setRevealed] = useState({});
  const [addingField, setAddingField] = useState(false);
  const [nf, setNf] = useState({ label: '', value: '', secret: true });
  const [err, setErr] = useState('');

  useEffect(() => {
    if (!doc) return;
    setErr('');
    setRevealed({});
    setAddingField(false);
    setNf({ label: '', value: '', secret: true });
    setF({ ...doc, favorite: !!doc.favorite });
    setFields(VaultDB.fieldsFor(doc.id));
  }, [doc]);

  const save = () => {
    if (!f.name?.trim()) return setErr('Enter document name');
    if (f.expiry_date && !validDate(f.expiry_date.trim())) return setErr('Expiry date must be YYYY-MM-DD');
    VaultDB.saveDocMeta({
      id: doc.id,
      name: f.name.trim(),
      folder_id: f.folder_id ?? null,
      tags: (f.tags || '').trim(),
      note: f.note || '',
      expiry_date: (f.expiry_date || '').trim(),
      favorite: f.favorite,
    });
    onSaved();
    onClose();
  };

  const addField = () => {
    if (!nf.label.trim() || !nf.value.trim()) return;
    VaultDB.saveField({ doc_id: doc.id, label: nf.label.trim(), value: nf.value.trim(), secret: nf.secret });
    setFields(VaultDB.fieldsFor(doc.id));
    setNf({ label: '', value: '', secret: true });
    setAddingField(false);
  };

  const copyVal = async (val) => {
    await Clipboard.setStringAsync(val);
    Alert.alert('Copied', 'Value copied to clipboard.');
  };

  return (
    <Sheet visible={!!doc} title={doc?.name || 'Document'} onClose={onClose} footer={[
      <Btn key="d" kind="danger" label="Delete" onPress={() => {
        Alert.alert('Delete document', `Remove "${doc.name}" from Vault?`, [
          { text: 'Cancel', style: 'cancel' },
          { text: 'Delete', style: 'destructive', onPress: async () => { await VaultDB.delDoc(doc); onSaved(); onClose(); } },
        ]);
      }} />,
      <Btn key="s" label="Save" style={{ flex: 1 }} onPress={save} />,
    ]}>
      <View style={{ flexDirection: 'row', gap: G.sm }}>
        <Btn kind="secondary" icon="open-in-new" label="Open / Share" style={{ flex: 1 }} onPress={() => VaultDB.shareDoc(doc).catch((e) => Alert.alert('Error', e.message))} />
        <Btn kind={f.favorite ? 'primary' : 'outline'} icon={f.favorite ? 'star' : 'star-border'} label={f.favorite ? 'Starred' : 'Star'} onPress={() => setF((x) => ({ ...x, favorite: !x.favorite }))} />
      </View>

      <Field label="Document name" value={f.name} onChangeText={(v) => setF((x) => ({ ...x, name: v }))} />

      <T v="label-md" c={C.textVar}>Folder</T>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: G.xs }}>
        <Chip label="None" on={!f.folder_id} onPress={() => setF((x) => ({ ...x, folder_id: null }))} />
        {folders.map((fol) => <Chip key={fol.id} label={fol.name} on={f.folder_id === fol.id} onPress={() => setF((x) => ({ ...x, folder_id: fol.id }))} />)}
      </View>

      <Field label="Tags (comma separated)" value={f.tags} onChangeText={(v) => setF((x) => ({ ...x, tags: v }))} placeholder="passport, id, tax" />
      <Field label="Expiry date (optional)" value={f.expiry_date} onChangeText={(v) => setF((x) => ({ ...x, expiry_date: v }))} placeholder="YYYY-MM-DD" />
      <Field label="Notes" value={f.note} onChangeText={(v) => setF((x) => ({ ...x, note: v }))} multiline />

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginTop: G.xs }}>
        <T v="title-md">Saved fields</T>
        <Pressable onPress={() => setAddingField((x) => !x)}><T v="label-md" c={C.secondary}>{addingField ? 'Cancel' : '+ Add field'}</T></Pressable>
      </View>

      {addingField ? (
        <View style={{ backgroundColor: C.low, borderRadius: R.md, padding: G.md, gap: G.sm }}>
          <Field label="Label" value={nf.label} onChangeText={(v) => setNf((x) => ({ ...x, label: v }))} placeholder="e.g. PAN, Policy No" />
          <Field label="Value" value={nf.value} onChangeText={(v) => setNf((x) => ({ ...x, value: v }))} placeholder="Enter number or detail" />
          <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
            <T v="label-md">Mask value on screen</T>
            <Switch value={nf.secret} onValueChange={(v) => setNf((x) => ({ ...x, secret: v }))} trackColor={{ true: C.secondary }} />
          </View>
          <Btn label="Add field" onPress={addField} />
        </View>
      ) : null}

      {fields.map((fld) => {
        const show = !fld.secret || !!revealed[fld.id];
        return (
          <View key={fld.id} style={{ flexDirection: 'row', alignItems: 'center', backgroundColor: C.low, borderRadius: R.md, padding: G.md, gap: G.sm }}>
            <View style={{ flex: 1 }}>
              <T v="label-md" c={C.textVar}>{fld.label}</T>
              <T v="label-lg">{show ? fld.value : VaultDB.maskValue(fld.value, true)}</T>
            </View>
            {fld.secret ? (
              <IconBtn icon={show ? 'visibility-off' : 'visibility'} label="Toggle visibility" size={34} onPress={() => setRevealed((r) => ({ ...r, [fld.id]: !r[fld.id] }))} />
            ) : null}
            <IconBtn icon="content-copy" label="Copy" size={34} onPress={() => copyVal(fld.value)} />
            <IconBtn icon="delete-outline" label="Delete field" size={34} onPress={() => { VaultDB.delField(fld.id); setFields(VaultDB.fieldsFor(doc.id)); }} />
          </View>
        );
      })}

      {err ? <T v="label-md" c={C.error}>{err}</T> : null}
    </Sheet>
  );
}

export default function Vault() {
  const { bump } = useApp();
  const [vVer, setVVer] = useState(0);
  const [folderId, setFolderId] = useState(null);
  const [favOnly, setFavOnly] = useState(false);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('newest');
  const [selDoc, setSelDoc] = useState(null);
  const [folSheet, setFolSheet] = useState({ visible: false, folder: null });

  const refresh = () => { setVVer((x) => x + 1); bump(); };

  const d = useMemo(() => ({
    folders: VaultDB.folders(),
    docs: VaultDB.docs({ folderId, favOnly, query, sort }),
    expiring: VaultDB.expiringDocs(60),
  }), [vVer, folderId, favOnly, query, sort]);

  const addDocument = async () => {
    try {
      const created = await VaultDB.importDoc(folderId);
      if (created) {
        refresh();
        setSelDoc(created);
      }
    } catch (e) {
      Alert.alert('Could not import file', e.message);
    }
  };

  const today = iso();
  const expiryBadge = (exp) => {
    if (!exp) return null;
    if (exp < today) return <Badge label={`Expired ${short(exp)}`} tone="error" />;
    return <Badge label={`Exp ${short(exp)}`} tone="warning" />;
  };

  return (
    <Page>
      <Card style={{ gap: G.md }}>
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
          <View>
            <T v="label-md" c={C.textVar}>Document Vault · Separate storage</T>
            <T v="title-lg">{d.docs.length} document{d.docs.length === 1 ? '' : 's'}</T>
          </View>
          <Btn icon="add" label="Add file" onPress={addDocument} />
        </View>
        <Field value={query} onChangeText={setQuery} placeholder="Search documents, tags, notes…" />
      </Card>

      {d.expiring.length > 0 ? (
        <Card style={{ backgroundColor: C.warningC, padding: G.md, gap: G.xs }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: G.xs }}>
            <Icon n="event-busy" s={18} c={C.onWarningC} />
            <T v="label-lg" c={C.onWarningC}>Needs attention ({d.expiring.length})</T>
          </View>
          {d.expiring.slice(0, 3).map((x) => (
            <Pressable key={x.id} onPress={() => setSelDoc(x)} style={{ flexDirection: 'row', justifyContent: 'space-between' }}>
              <T v="body-md" c={C.onWarningC}>{x.name}</T>
              <T v="label-md" c={C.onWarningC}>{x.expiry_date < today ? 'Expired' : short(x.expiry_date)}</T>
            </Pressable>
          ))}
        </Card>
      ) : null}

      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: G.xs }}>
        <Chip label="All" on={folderId === null && !favOnly} onPress={() => { setFolderId(null); setFavOnly(false); }} />
        <Chip label="★ Favorites" on={favOnly} onPress={() => { setFavOnly((x) => !x); setFolderId(null); }} />
        {d.folders.map((fol) => (
          <Chip
            key={fol.id}
            label={`${fol.name} (${fol.doc_count})`}
            on={folderId === fol.id}
            onPress={() => { setFavOnly(false); setFolderId(folderId === fol.id ? null : fol.id); }}
          />
        ))}
        <Chip label="+ Folder" on={false} onPress={() => setFolSheet({ visible: true, folder: null })} />
      </ScrollView>

      <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
        <SectionTitle title={favOnly ? 'Favorites' : folderId ? (d.folders.find((x) => x.id === folderId)?.name || 'Folder') : 'All documents'} />
        <Pressable onPress={() => { const i = SORTS.findIndex((s) => s[0] === sort); setSort(SORTS[(i + 1) % SORTS.length][0]); }}>
          <T v="label-md" c={C.secondary}>Sort: {SORTS.find((s) => s[0] === sort)?.[1]}</T>
        </Pressable>
      </View>

      {d.docs.length === 0 ? (
        <Empty text="No documents here yet. Tap Add file to store IDs, bills, medical records, or PDFs." />
      ) : (
        d.docs.map((doc) => (
          <Card key={doc.id} onPress={() => setSelDoc(doc)} style={{ flexDirection: 'row', alignItems: 'center', padding: G.lg, gap: G.md }}>
            <View style={{ width: 40, height: 40, borderRadius: R.md, backgroundColor: doc.folder_color || C.secondary, alignItems: 'center', justifyContent: 'center' }}>
              <Icon n="description" s={20} c="#fff" />
            </View>
            <View style={{ flex: 1, gap: 4 }}>
              <T v="label-lg" numberOfLines={1}>{doc.name}</T>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: G.xs, alignItems: 'center' }}>
                {doc.folder_name ? <T v="label-md" c={C.textVar}>{doc.folder_name}</T> : null}
                {doc.size ? <T v="label-md" c={C.textVar}>· {VaultDB.formatBytes(doc.size)}</T> : null}
                {expiryBadge(doc.expiry_date)}
              </View>
            </View>
            <IconBtn
              icon={doc.favorite ? 'star' : 'star-border'}
              label="Favorite"
              size={34}
              bg="transparent"
              c={doc.favorite ? C.primary : C.textVar}
              onPress={() => { VaultDB.toggleFavorite(doc.id, !doc.favorite); refresh(); }}
            />
          </Card>
        ))
      )}

      <DocDetailSheet doc={selDoc} folders={d.folders} onClose={() => setSelDoc(null)} onSaved={refresh} />
      <FolderSheet visible={folSheet.visible} folder={folSheet.folder} onClose={() => setFolSheet({ visible: false, folder: null })} onSaved={refresh} />
    </Page>
  );
}
