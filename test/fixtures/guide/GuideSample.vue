<!-- A view as the guide reads it: each control below is either what the guide asks for or one
     thing it refuses. test/guide.test.mjs names the lines. -->
<template>
  <section data-tour="sample-purpose">
    <button type="button" @click="close"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
    <button type="button" v-tip="$t('guide.close')" @click="close"><span class="material-symbols-outlined" aria-hidden="true">close</span></button>
    <button type="button" :disabled="busy" @click="send">Send</button>
    <button type="button" :disabled="busy" v-tip="$t('guide.next')" @click="send">Send</button>
    <button type="button" title="Delete" @click="remove">Delete</button>
    <input v-model="query" placeholder="Search" />
    <label>Name <input v-model="name" /></label>
    <div @click="open">Open</div>
    <div role="button" tabindex="0" @click="open" @keydown.enter="open">Open</div>
    <BzThing title="A component's own prop" />
    <p data-tour="sample-result">Words with no catalog entry</p>
    <span>{{ mode === 'image' ? 'Picture' : code.split('').join(' ') }}</span>
    <code-hint>ABCD-EFGH</code-hint>
    <div class="backdrop" @click.self="close"></div>
  </section>
</template>
