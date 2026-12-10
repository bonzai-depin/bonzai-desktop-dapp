<!-- The ways words reached the page past the first guard, one per line. test/guide.test.mjs names the lines. -->
<template>
  <section class="columns">
    <p>{{ ready ? $t('guide.next') : 'Words in the other branch' }}</p>
    <p>{{ $ui('Words the bridge looks up') }}</p>
    <BzPanel heading="Words in a prop" :description="'Words in a bound prop'" />
    <button type="button" :disabled="busy" v-tip="busy ? '' : $t('guide.next')">Go</button>
    <p>{{ $t(row.label) }}</p>
    <p>{{ $t(open ? 'guide.close' : 'guide.next') }}</p>
    <p>{{ $t(missing ? `guide.${missing}` : 'guide.close') }}</p>
    <button type="button" class="button is-primary mt-2" v-tip="$t('guide.next')" @click="go">Go</button>
  </section>
</template>
