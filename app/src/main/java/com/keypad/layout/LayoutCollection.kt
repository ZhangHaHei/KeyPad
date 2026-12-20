package com.keypad.layout

import java.util.UUID

/** Profile keys are stable IDs; names are presentation only, including duplicates. */
data class LayoutCollection(
    val selected: String,
    val profiles: Map<String, Map<String, PadLayout>>,
    val names: Map<String, String> = profiles.keys.associateWith { it }
) {
    val current get() = profiles.getValue(selected)
    fun nameOf(id: String) = names[id] ?: id
    /** Never redirect an explicitly pinned shortcut to an unrelated layout after deletion. */
    fun quickTarget(binding: String, previous: String?): String? {
        val back = previous?.takeIf { it != selected && it in profiles }
        if (binding == "back") return back
        if (binding.startsWith("id:")) return binding.removePrefix("id:").takeIf { it != selected && it in profiles }
        // Without history only a two-layout library has an unambiguous other side.
        return back ?: profiles.keys.singleOrNull { it != selected }
    }
    fun replaceCurrent(variants: Map<String, PadLayout>) = copy(profiles = profiles + (selected to variants))
    fun add(name: String, variants: Map<String, PadLayout>): LayoutCollection {
        require(name.isNotBlank() && name.length <= 40) { "布局名称应为 1 至 40 个字符" }
        val id = UUID.randomUUID().toString()
        return copy(selected = id, profiles = profiles + (id to variants), names = names + (id to name))
    }
    fun addImported(name: String, variants: Map<String, PadLayout>): LayoutCollection {
        val used = profiles.keys.mapTo(mutableSetOf()) { nameOf(it).trim() }
        val base = name.trim()
        var next = base
        var number = 2
        while (next in used) {
            val suffix = "（${number++}）"
            // The layout format limits names to 40 UTF-16 units. Keep emoji intact.
            val prefix = base.take(40 - suffix.length).dropLastWhile { it.isHighSurrogate() || it.isWhitespace() }
            next = prefix + suffix
        }
        return add(next, variants)
    }

    /** Build once so the confirmation describes the same names and identities that will be saved. */
    fun planImport(imported: LayoutCollection, skipped: Int): LayoutImportPlan {
        require(profiles.size + imported.profiles.size <= 256) {
            "现有 ${profiles.size} 套布局，导入后将超过 256 套上限。请先整理布局。"
        }
        val renamed = mutableListOf<Pair<String, String>>()
        var next = this
        var selectedId: String? = null
        for ((id, variants) in imported.profiles) {
            val name = imported.nameOf(id)
            next = next.addImported(name, variants)
            val newName = next.nameOf(next.selected)
            if (name != newName) renamed += name to newName
            if (id == imported.selected) selectedId = next.selected
        }
        val after = next.copy(selected = requireNotNull(selectedId) { "备份缺少当前布局" })
        return LayoutImportPlan(this, after, imported.profiles.size, renamed, skipped)
    }
    companion object {
        fun legacy(selected: String, profiles: Map<String, Map<String, PadLayout>>): LayoutCollection {
            val ids = profiles.keys.associateWith { UUID.nameUUIDFromBytes(("keypad-layout:" + it).toByteArray(Charsets.UTF_8)).toString() }
            return LayoutCollection(ids.getValue(selected), profiles.mapKeys { ids.getValue(it.key) }, ids.entries.associate { it.value to it.key })
        }
    }
}

data class LayoutImportPlan(
    val before: LayoutCollection,
    val after: LayoutCollection,
    val count: Int,
    val renamed: List<Pair<String, String>>,
    val skipped: Int,
)

/** Track committed selections only. A temporary hold never selects a layout. */
class LayoutHistory {
    var current: String? = null; private set
    var previous: String? = null; private set
    fun restore(layouts: LayoutCollection, last: String?, from: String?) {
        current = layouts.selected
        previous = from?.takeIf { last == current && it != current && it in layouts.profiles }
    }
    fun use(id: String) {
        if (id == current) return
        previous = current
        current = id
    }
    fun reconcile(ids: Set<String>) {
        if (previous !in ids) previous = null
        if (current !in ids) current = null
    }
}
