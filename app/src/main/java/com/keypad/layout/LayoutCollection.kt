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
    fun replaceCurrent(variants: Map<String, PadLayout>) = copy(profiles = profiles + (selected to variants))
    fun add(name: String, variants: Map<String, PadLayout>): LayoutCollection {
        require(name.isNotBlank() && name.length <= 40) { "布局名称应为 1 至 40 个字符" }
        val id = UUID.randomUUID().toString()
        return copy(selected = id, profiles = profiles + (id to variants), names = names + (id to name))
    }
    companion object {
        fun legacy(selected: String, profiles: Map<String, Map<String, PadLayout>>): LayoutCollection {
            val ids = profiles.keys.associateWith { UUID.nameUUIDFromBytes(("keypad-layout:" + it).toByteArray(Charsets.UTF_8)).toString() }
            return LayoutCollection(ids.getValue(selected), profiles.mapKeys { ids.getValue(it.key) }, ids.entries.associate { it.value to it.key })
        }
    }
}

/** Only layouts actually opened for control enter the two-way history. */
class LayoutHistory {
    var current: String? = null; private set
    var previous: String? = null; private set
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
